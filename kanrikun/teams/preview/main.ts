// 模擬 SharePoint で専用画面を動かす。会社の環境には接続しない。
import { Gateway } from '../src/component/gateway';
import { KanrikunApp } from '../src/component/ui';
import type { IPerson } from '../src/component/spec';
import { FakeSharePoint, WEB_URL } from '../src/testing/fakeSharePoint';

const PEOPLE: IPerson[] = [
  { id: 1, name: '山本 美咲' }, { id: 2, name: '小林 悠斗' }, { id: 3, name: '佐々木 凛' }, { id: 4, name: '中村 翼' }
];
const START: number = Date.parse('2026-01-13T09:00:00+09:00');
const opened: number = Date.now();
const now = (): number => START + Date.now() - opened;

const fake: FakeSharePoint = new FakeSharePoint();
const person = (id: number): object => ({ Id: id, Title: PEOPLE[id - 1].name });
const due = (value: string): string => new Date(`2026-${value}:00+09:00`).toISOString();

function seed(): void {
  fake.createList();
  const add = (title: string, project: string, phase: string, owner: number, reviewer: number, status: string, progress: number,
    submit: string, review: string, attachments: boolean = false): void => {
    fake.add({
      title, project, phase, kind: '依頼', status, progress, owner: person(owner), reviewer: person(reviewer),
      submitDue: due(submit), reviewDue: due(review), request: `${title}してください。\n終わったら確認を依頼してください。`,
      report: progress ? `${progress}％まで進めました。` : ''
    }, attachments);
  };
  add('会場の座席表を作成', '新人研修', '会場準備', 1, 2, '未着手', 0, '01-12T17:00', '01-16T17:00');
  add('研修資料の初稿を確認', '新人研修', '原稿確認', 2, 1, '確認待ち', 90, '01-12T12:00', '01-13T15:00', true);
  add('備品リストを更新', '棚卸し', '数量確認', 1, 2, '進行中', 60, '01-14T17:00', '01-16T17:00', true);
  add('案内チラシを修正', '館内案内', '校正', 3, 1, '差戻し', 75, '01-15T17:00', '01-19T17:00', true);
  add('来月の研修日程を調整', '新人研修', '会場予約', 1, 2, '進行中', 40, '01-18T17:00', '01-20T17:00');
  add('月次の在庫集計を提出', '棚卸し', '集計', 4, 2, '未着手', 0, '01-20T17:00', '02-02T17:00');
  add('受付手順を改訂', '館内案内', '最終確認', 2, 1, '完了', 100, '01-09T17:00', '01-12T17:00');
}

function mount(element: HTMLElement, userId: number, canManageLists: boolean = true): KanrikunApp {
  const app: KanrikunApp = new KanrikunApp(element, new Gateway(WEB_URL, fake.as(PEOPLE[userId - 1])),
    { siteTitle: '試行チーム（架空）', siteUrl: WEB_URL, canManageLists, now });
  app.start();
  return app;
}

const query: URLSearchParams = new URLSearchParams(location.search);
Object.assign(window, { kanri: { fake, mount, seed } });
if (!query.has('bare')) {
  if (!query.has('setup')) seed();
  const element: HTMLElement = document.getElementById('app')!;
  const select: HTMLSelectElement = document.getElementById('user') as HTMLSelectElement;
  const roles: string[] = ['担当者', '確認者', '', ''];
  PEOPLE.forEach((one, index) => select.append(new Option(one.name + (roles[index] && `（備品リストの${roles[index]}）`), String(one.id))));
  select.value = String(Number(query.get('user')) || 1);
  document.getElementById('demo')!.hidden = false;
  let app: KanrikunApp = mount(element, Number(select.value));
  // 同じデータのまま、別の利用者の画面に切り替える。
  select.addEventListener('change', () => {
    app.dispose();
    app = mount(element, Number(select.value));
  });
  // 項目フォームは Lists の画面なので、プレビューでは開けない。
  document.addEventListener('click', event => {
    if (!(event.target as Element).closest('a')) return;
    event.preventDefault();
    (document.getElementById('note-dialog') as HTMLDialogElement).showModal();
  });
}
