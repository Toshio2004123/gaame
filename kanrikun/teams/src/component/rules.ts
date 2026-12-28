// 業務の規則と集計。基本設計書 第3・4・6章に対応する。画面と通信には依存しない。
import type { IPerson, ITask, ITaskChange } from './spec';

export type DueKind = 'submit' | 'review';
export type Action = 'save' | 'submit' | 'return' | 'complete';
export type Filter = 'all' | 'mine' | 'review' | 'overdue';
export type Urgency = 'overdue' | 'h6' | 'h24' | 'd3';

const HOUR: number = 60 * 60 * 1000;
const DAY: number = 24 * HOUR;
const JST: number = 9 * HOUR;

export const URGENCY_LABELS: Record<Urgency, string> = {
  overdue: '期限超過', h6: '6時間以内', h24: '24時間以内', d3: '3日以内'
};
export const DUE_LABELS: Record<DueKind, string> = { submit: '提出', review: '確認' };

// ---- 期限 ----

export interface IDue {
  kind: DueKind;
  at?: number;
}

/** 次の期限。確認待ちは確認期限、それ以外の未完了は提出期限。 */
export function nextDue(task: ITask): IDue | undefined {
  if (task.status === '完了') return undefined;
  return task.status === '確認待ち' ? { kind: 'review', at: task.reviewDue } : { kind: 'submit', at: task.submitDue };
}

export function isOverdue(task: ITask, now: number): boolean {
  const at: number | undefined = nextDue(task)?.at;
  return at !== undefined && at <= now;
}

export function urgencyOf(at: number, now: number): Urgency | undefined {
  const left: number = at - now;
  if (left <= 0) return 'overdue';
  if (left <= 6 * HOUR) return 'h6';
  if (left <= 24 * HOUR) return 'h24';
  if (left <= 72 * HOUR) return 'd3';
  return undefined;
}

export interface INotice {
  task: ITask;
  kind: DueKind;
  at: number;
  urgency: Urgency;
}

/** 対応中の本人に出す通知。一覧の絞り込みとは独立して計算する。 */
export function noticesFor(tasks: readonly ITask[], meId: number, now: number): INotice[] {
  const notices: INotice[] = [];
  for (const task of tasks) {
    const due: IDue | undefined = nextDue(task);
    if (!due || due.at === undefined) continue;
    const person: IPerson | undefined = due.kind === 'review' ? task.reviewer : task.owner;
    if (person?.id !== meId) continue;
    const urgency: Urgency | undefined = urgencyOf(due.at, now);
    if (urgency) notices.push({ task, kind: due.kind, at: due.at, urgency });
  }
  return notices.sort((a, b) => a.at - b.at || b.task.id - a.task.id);
}

// ---- 一覧 ----

export function sortTasks(tasks: readonly ITask[]): ITask[] {
  const dueAt = (task: ITask): number =>
    (task.status === '確認待ち' ? task.reviewDue : task.submitDue) ?? Number.MAX_SAFE_INTEGER;
  const done = (task: ITask): number => task.status === '完了' ? 1 : 0;
  return [...tasks].sort((a, b) => done(a) - done(b) || dueAt(a) - dueAt(b) || b.id - a.id);
}

export function matchesFilter(task: ITask, filter: Filter, meId: number, now: number): boolean {
  switch (filter) {
    case 'mine': return task.status !== '完了' && task.owner?.id === meId;
    case 'review': return task.status === '確認待ち' && task.reviewer?.id === meId;
    case 'overdue': return isOverdue(task, now);
    default: return true;
  }
}

const fold = (text: string): string => text.normalize('NFKC').toLowerCase();

/** 空白で区切った語をすべて含む業務だけを残す。 */
export function matchesQuery(task: ITask, query: string): boolean {
  const words: string[] = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const target: string = fold([
    task.title, task.project, task.phase, task.owner?.name ?? '', task.reviewer?.name ?? '', task.status, `#${task.id}`
  ].join('\n'));
  return words.every(word => target.includes(word));
}

export interface IOwnerSummary {
  owner?: IPerson;
  tasks: ITask[];
  done: number;
  average: number;
}

export function summarizeByOwner(tasks: readonly ITask[]): IOwnerSummary[] {
  const groups: Map<number, ITask[]> = new Map();
  for (const task of tasks) {
    const key: number = task.owner?.id ?? 0;
    const group: ITask[] | undefined = groups.get(key);
    if (group) group.push(task); else groups.set(key, [task]);
  }
  return Array.from(groups.values())
    .map(group => ({
      owner: group[0].owner,
      tasks: sortTasks(group),
      done: group.filter(task => task.status === '完了').length,
      average: Math.round(group.reduce((sum, task) => sum + task.progress, 0) / group.length)
    }))
    .sort((a, b) => Number(!a.owner) - Number(!b.owner)
      || (a.owner?.name ?? '').localeCompare(b.owner?.name ?? '', 'ja')
      || (a.owner?.id ?? 0) - (b.owner?.id ?? 0));
}

// ---- 日本時間 ----

export interface IMonth {
  year: number;
  /** 1～12 */
  month: number;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** 日本時間の日付（YYYY-MM-DD）。 */
export function dayKey(at: number): string {
  return new Date(at + JST).toISOString().slice(0, 10);
}

export function formatTime(at: number): string {
  return new Date(at + JST).toISOString().slice(11, 16);
}

/** 今年は月日と時刻、ほかの年は年も付ける。 */
export function formatDateTime(at: number, now: number): string {
  const day: string = dayKey(at);
  const date: string = day.slice(0, 4) === dayKey(now).slice(0, 4) ? day.slice(5) : day;
  return `${date.replace(/-/g, '/')} ${formatTime(at)}`;
}

export function monthOf(at: number): IMonth {
  const [year, month] = dayKey(at).split('-').map(Number);
  return { year, month };
}

export function shiftMonth(value: IMonth, amount: number): IMonth {
  const index: number = value.year * 12 + value.month - 1 + amount;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export interface ICalendarDay {
  key: string;
  day: number;
  inMonth: boolean;
}

/** 日曜始まりで、その月を含む週だけを返す。 */
export function calendarDays(value: IMonth): ICalendarDay[] {
  const first: number = Date.UTC(value.year, value.month - 1, 1);
  const last: number = Date.UTC(value.year, value.month, 0);
  const start: number = first - new Date(first).getUTCDay() * DAY;
  const end: number = last + (6 - new Date(last).getUTCDay()) * DAY;
  const days: ICalendarDay[] = [];
  for (let at: number = start; at <= end; at += DAY) {
    const date: Date = new Date(at);
    days.push({
      key: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
      day: date.getUTCDate(),
      inMonth: at >= first && at <= last
    });
  }
  return days;
}

export function dueOf(task: ITask, kind: DueKind): number | undefined {
  return kind === 'submit' ? task.submitDue : task.reviewDue;
}

/** 日付ごとに、期限の時刻順で業務をまとめる。期限のない業務は含めない。 */
export function groupByDay(tasks: readonly ITask[], kind: DueKind): Map<string, ITask[]> {
  const days: Map<string, ITask[]> = new Map();
  const dated: ITask[] = tasks.filter(task => dueOf(task, kind) !== undefined)
    .sort((a, b) => dueOf(a, kind)! - dueOf(b, kind)! || b.id - a.id);
  for (const task of dated) {
    const key: string = dayKey(dueOf(task, kind)!);
    const group: ITask[] | undefined = days.get(key);
    if (group) group.push(task); else days.set(key, [task]);
  }
  return days;
}

// ---- 状態の変更 ----

export function actionsFor(task: ITask, meId: number): Action[] {
  if (task.status === '完了') return [];
  if (task.status === '確認待ち') return task.reviewer?.id === meId ? ['return', 'complete'] : [];
  return task.owner?.id === meId ? ['save', 'submit'] : [];
}

/** 0～100の整数だけを受け付ける。 */
export function parseProgress(text: string): number | undefined {
  const value: string = text.normalize('NFKC').trim();
  if (!/^\d{1,3}$/.test(value)) return undefined;
  const number: number = Number(value);
  return number <= 100 ? number : undefined;
}

export interface ITaskInput {
  progress: string;
  report: string;
}

export type ChangeResult = { ok: true; change: ITaskChange } | { ok: false; reasons: string[] };

const lines = (text: string): string => text.replace(/\r\n?/g, '\n');

/** 操作できるかと入力条件を検証し、保存する値を決める。 */
export function planChange(task: ITask, action: Action, input: ITaskInput, meId: number): ChangeResult {
  if (!actionsFor(task, meId).includes(action)) {
    return { ok: false, reasons: ['この業務の状態または役割では、この操作を行えません。'] };
  }
  if (action === 'complete') return { ok: true, change: { status: '完了', progress: 100 } };
  if (action === 'return') {
    return { ok: true, change: { status: '差戻し', progress: task.progress === 100 ? 99 : task.progress } };
  }

  const reasons: string[] = [];
  const progress: number | undefined = parseProgress(input.progress);
  if (progress === undefined) reasons.push('進捗率は0～100の整数で入力してください。');
  if (action === 'submit') {
    if (!task.reviewer) reasons.push('確認者が未設定です。「業務を編集」で指定してください。');
    if (task.reviewDue === undefined) reasons.push('確認期限が未設定です。「業務を編集」で指定してください。');
    if (!input.report.trim() && !task.hasAttachments) reasons.push('報告内容を入力するか、資料を添付してください。');
  }
  if (progress === undefined || reasons.length) return { ok: false, reasons };

  const change: ITaskChange = { status: action === 'submit' ? '確認待ち' : '進行中', progress };
  if (lines(input.report) !== lines(task.report)) change.report = lines(input.report);
  return { ok: true, change };
}
