import * as rules from './rules';
import type { ITask } from './spec';

const HOUR: number = 3600000;
const at = (jst: string): number => Date.parse(`${jst}:00+09:00`);
const A = { id: 1, name: '山本 美咲' };
const B = { id: 2, name: '小林 悠斗' };

const task = (values: Partial<ITask> = {}): ITask => ({
  id: 1, etag: '"1"', title: '備品リストを更新', project: '棚卸し', phase: '数量確認', kind: '依頼', status: '進行中', progress: 60,
  request: '', report: '', owner: A, reviewer: B, reviewDue: at('2026-01-16T17:00'), hasAttachments: false, ...values
});
const input = (progress: string, report: string = ''): rules.ITaskInput => ({ progress, report });

describe('進捗率の入力（T04）', () => {
  it.each([['0', 0], ['100', 100], [' 60 ', 60], ['８０', 80]])('%s を受け付ける', (text, value) => {
    expect(rules.parseProgress(text)).toBe(value);
  });
  it.each(['-1', '1.5', '101', '', 'abc', '1e2', '5 0'])('%s を拒否する', text => {
    expect(rules.parseProgress(text)).toBeUndefined();
  });
});

describe('状態の変更（T04・T06）', () => {
  it('100％を保存しても完了にしない', () => {
    expect(rules.planChange(task(), 'save', input('100'), A.id)).toEqual({ ok: true, change: { status: '進行中', progress: 100 } });
  });
  it('報告内容は変わったときだけ送る。改行コードの違いは変更とみなさない', () => {
    const saved: ITask = task({ report: '一行目\r\n二行目' });
    expect(rules.planChange(saved, 'save', input('60', '一行目\n二行目'), A.id)).toEqual({ ok: true, change: { status: '進行中', progress: 60 } });
    expect(rules.planChange(saved, 'save', input('60', ''), A.id)).toEqual({ ok: true, change: { status: '進行中', progress: 60, report: '' } });
  });
  it('確認依頼の不足を、それぞれ理由で示す', () => {
    const reasons = (values: Partial<ITask>, report: string): string[] => {
      const result: rules.ChangeResult = rules.planChange(task(values), 'submit', input('60', report), A.id);
      return result.ok ? [] : result.reasons;
    };
    expect(reasons({ reviewer: undefined }, '済')).toEqual([expect.stringContaining('確認者')]);
    expect(reasons({ reviewDue: undefined }, '済')).toEqual([expect.stringContaining('確認期限')]);
    expect(reasons({}, ' \n　')).toEqual([expect.stringContaining('報告内容')]);
    expect(reasons({ hasAttachments: true }, '')).toEqual([]);
  });
  it('提出期限と100％は提出の条件にせず、入力した進捗率のまま提出する', () => {
    expect(rules.planChange(task({ submitDue: undefined, status: '差戻し' }), 'submit', input('70', '済'), A.id))
      .toEqual({ ok: true, change: { status: '確認待ち', progress: 70, report: '済' } });
  });
  it('差戻しは100％だけ99％にし、完了は100％にする', () => {
    const waiting = (progress: number): ITask => task({ status: '確認待ち', progress });
    const run = (progress: number, action: rules.Action): rules.ChangeResult => rules.planChange(waiting(progress), action, input(''), B.id);
    expect(run(100, 'return')).toEqual({ ok: true, change: { status: '差戻し', progress: 99 } });
    expect(run(80, 'return')).toEqual({ ok: true, change: { status: '差戻し', progress: 80 } });
    expect(run(80, 'complete')).toEqual({ ok: true, change: { status: '完了', progress: 100 } });
  });
  it('役割と状態に合う操作だけを出す', () => {
    expect(rules.actionsFor(task(), A.id)).toEqual(['save', 'submit']);
    expect(rules.actionsFor(task(), B.id)).toEqual([]);
    expect(rules.actionsFor(task({ status: '確認待ち' }), A.id)).toEqual([]);
    expect(rules.actionsFor(task({ status: '確認待ち' }), B.id)).toEqual(['return', 'complete']);
    expect(rules.actionsFor(task({ status: '完了' }), A.id)).toEqual([]);
    expect(rules.planChange(task(), 'complete', input(''), B.id).ok).toBe(false);
  });
});

describe('期限の通知（T08）', () => {
  const now: number = at('2026-01-13T09:00');
  const urgencies = (status: ITask['status'], me: number): (string | undefined)[] => [73, 72, 24, 6, 0].map(hours => {
    const due: number = now + hours * HOUR;
    return rules.noticesFor([task({ status, submitDue: due, reviewDue: due })], me, now)[0]?.urgency;
  });
  it('残り73・72・24・6・0時間の境目', () => {
    expect(urgencies('進行中', A.id)).toEqual([undefined, 'd3', 'h24', 'h6', 'overdue']);
    expect(urgencies('確認待ち', B.id)).toEqual([undefined, 'd3', 'h24', 'h6', 'overdue']);
  });
  it('対応中の本人だけに出し、完了と期限なしは除く', () => {
    expect(urgencies('進行中', B.id).filter(Boolean)).toEqual([]);
    expect(urgencies('確認待ち', A.id).filter(Boolean)).toEqual([]);
    expect(urgencies('差戻し', 3).filter(Boolean)).toEqual([]);
    expect(urgencies('完了', A.id).filter(Boolean)).toEqual([]);
    expect(rules.noticesFor([task({ submitDue: undefined })], A.id, now)).toEqual([]);
  });
  it('要件定義書の例（金曜17時の確認期限）と一致する', () => {
    const due: number = at('2026-01-16T17:00');
    expect(['2026-01-13T16:59', '2026-01-13T17:00', '2026-01-15T17:00', '2026-01-16T11:00', '2026-01-16T17:00']
      .map(time => rules.urgencyOf(due, at(time)))).toEqual([undefined, 'd3', 'h24', 'h6', 'overdue']);
  });
});

describe('一覧と集計（T03・T07）', () => {
  const now: number = at('2026-01-13T09:00');
  it('未完了、次の期限、IDの降順で並べ、期限なしは末尾に置く', () => {
    const early: number = at('2026-01-14T09:00');
    const late: number = at('2026-01-20T09:00');
    const tasks: ITask[] = [
      task({ id: 1, status: '完了', submitDue: early }), task({ id: 2 }), task({ id: 3, submitDue: late }),
      task({ id: 4, status: '確認待ち', submitDue: late, reviewDue: early }), task({ id: 5, submitDue: early }),
      task({ id: 6, status: '完了' })
    ];
    expect(rules.sortTasks(tasks).map(t => t.id)).toEqual([5, 4, 3, 2, 1, 6]);
  });
  it('検索は対象の列を部分一致で調べ、全角と半角を区別しない', () => {
    const target: ITask = task({ id: 12, title: 'ＰＣの棚卸し' });
    for (const query of ['', 'pc', '数量', '山本', '小林', '進行', '#12', '棚卸し 美咲']) expect(rules.matchesQuery(target, query)).toBe(true);
    for (const query of ['印刷', '棚卸し 佐藤']) expect(rules.matchesQuery(target, query)).toBe(false);
  });
  it('絞り込みは未完了の担当、確認待ち、期限到達後を選ぶ', () => {
    expect(rules.matchesFilter(task(), 'mine', A.id, now)).toBe(true);
    expect(rules.matchesFilter(task({ status: '完了' }), 'mine', A.id, now)).toBe(false);
    expect(rules.matchesFilter(task({ status: '確認待ち' }), 'review', B.id, now)).toBe(true);
    expect(rules.matchesFilter(task(), 'review', B.id, now)).toBe(false);
    expect(rules.matchesFilter(task({ submitDue: now }), 'overdue', A.id, now)).toBe(true);
    expect(rules.matchesFilter(task({ status: '完了', submitDue: now }), 'overdue', A.id, now)).toBe(false);
  });
  it('80％と完了100％の2件なら、完了1件・平均90％', () => {
    const [summary] = rules.summarizeByOwner([task({ progress: 80 }), task({ id: 2, status: '完了', progress: 100 })]);
    expect([summary.done, summary.tasks.length, summary.average]).toEqual([1, 2, 90]);
  });
  it('同姓同名はIDで分け、担当者なしは最後に置く', () => {
    const groups: rules.IOwnerSummary[] = rules.summarizeByOwner([
      task({ owner: undefined }), task({ id: 2 }), task({ id: 3, owner: { id: 9, name: A.name } })
    ]);
    expect(groups.map(group => group.owner?.id)).toEqual([1, 9, undefined]);
  });
});

describe('カレンダーと日本時間（T07）', () => {
  it('日本時間の日付で分け、期限のない業務は含めない', () => {
    const days: Map<string, ITask[]> = rules.groupByDay([
      task({ id: 1, submitDue: at('2026-02-01T17:00') }), task({ id: 2, submitDue: at('2026-02-01T00:00') }),
      task({ id: 3, submitDue: at('2026-01-31T23:59') }), task({ id: 4 })
    ], 'submit');
    expect(Array.from(days, ([day, tasks]) => [day, tasks.map(t => t.id)])).toEqual([['2026-01-31', [3]], ['2026-02-01', [2, 1]]]);
  });
  it('日曜始まりで月を含む週を並べる', () => {
    const february: rules.ICalendarDay[] = rules.calendarDays({ year: 2026, month: 2 });
    expect([february.length, february[0].key, february[27].key]).toEqual([28, '2026-02-01', '2026-02-28']);
    const january: rules.ICalendarDay[] = rules.calendarDays({ year: 2026, month: 1 });
    expect([january.length, january[0].key, january[0].inMonth, january[34].key]).toEqual([35, '2025-12-28', false, '2026-01-31']);
  });
  it('月の移動で年をまたぐ', () => {
    expect(rules.shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(rules.shiftMonth({ year: 2025, month: 12 }, 1)).toEqual({ year: 2026, month: 1 });
  });
  it('別の年の期限には年を付ける', () => {
    expect(rules.formatDateTime(at('2026-01-12T17:00'), at('2026-05-01T00:00'))).toBe('01/12 17:00');
    expect(rules.formatDateTime(at('2027-01-01T08:30'), at('2026-05-01T00:00'))).toBe('2027/01/01 08:30');
  });
});
