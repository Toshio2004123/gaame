import { FakeSharePoint, LIST_ID, WEB_URL, type IFakeField, type IRequest } from '../testing/fakeSharePoint';
import { Gateway } from './gateway';
import { fieldDefinitions, type ISnapshot } from './spec';

const A = { id: 1, name: '山本 美咲' };
const row = (user: typeof A): object => ({ Id: user.id, Title: user.name });

function setup(create: boolean = true): { fake: FakeSharePoint; gateway: Gateway } {
  const fake: FakeSharePoint = new FakeSharePoint();
  if (create) fake.createList();
  return { fake, gateway: new Gateway(`${WEB_URL}/`, fake.as(A)) };
}
async function load(gateway: Gateway): Promise<ISnapshot> {
  await gateway.discover();
  return gateway.load();
}
const posts = (fake: FakeSharePoint): IRequest[] => fake.requests.filter(request => request.method === 'POST');

describe('リストの作成（T01）', () => {
  it('見つからなくても、自動では作成しない', async () => {
    const { fake, gateway } = setup(false);
    expect(await gateway.discover()).toBe(false);
    expect(posts(fake)).toEqual([]);
  });
  it('17列・添付・版管理つきの空のリストを作り、そのまま読み込める', async () => {
    const { fake, gateway } = setup(false);
    await gateway.create();
    expect(fieldDefinitions).toHaveLength(17);
    expect(fake.list!.settings).toMatchObject({ BaseTemplate: 100, EnableAttachments: true, EnableVersioning: true });
    for (const definition of fieldDefinitions) {
      expect(fake.list!.fields.find(f => f.InternalName === definition.internalName))
        .toMatchObject({ Title: definition.label, TypeAsString: definition.types[0] });
    }
    expect((await load(gateway)).tasks).toEqual([]);
  });
  it('同名のリストがあれば作成しない。確認の後に作られた場合も同じ', async () => {
    const { fake, gateway } = setup(false);
    await gateway.discover();
    fake.createList();
    await expect(gateway.create()).rejects.toMatchObject({ kind: 'conflict' });
    expect(posts(fake)).toEqual([]);
  });
  it('途中で失敗したら止め、削除や再作成をしない', async () => {
    const { fake, gateway } = setup(false);
    fake.fail = request => String(JSON.stringify(request.body)).includes('KrPhase') ? 403 : undefined;
    await expect(gateway.create()).rejects.toMatchObject({ kind: 'schema' });
    expect(posts(fake).filter(request => request.path === '/lists')).toHaveLength(1);
    expect(posts(fake).some(request => request.headers['X-HTTP-Method'] === 'DELETE')).toBe(false);
    fake.fail = undefined;
    await expect(gateway.discover()).rejects.toMatchObject({ kind: 'schema' });
  });
});

describe('列の照合', () => {
  it('内部名が違っても、表示名が一致する列を使う', async () => {
    const { fake, gateway } = setup();
    fake.add({ project: '棚卸し' });
    const field = fake.list!.fields.find(f => f.Title === 'PJ')!;
    field.InternalName = field.EntityPropertyName = 'OData__x0050_J';
    fake.items[0].values.OData__x0050_J = '棚卸し';
    expect((await load(gateway)).tasks[0].project).toBe('棚卸し');
  });
  it('表示名が違えば内部名で照合する', async () => {
    const { fake, gateway } = setup();
    fake.list!.fields.find(f => f.Title === 'PJ')!.Title = 'プロジェクト';
    expect(await gateway.discover()).toBe(true);
  });
  it('列の不足・型違い・重複・選択肢の不足・書込不可を、列名つきで止める', async () => {
    const { fake, gateway } = setup();
    const find = (title: string): IFakeField =>
      fake.list!.fields.find(f => f.Title === title)!;
    fake.list!.fields = fake.list!.fields.filter(f => f.Title !== 'PJ');
    find('担当者').TypeAsString = 'UserMulti';
    fake.list!.fields.push({ ...find('工程') });
    find('状態').Choices = ['未着手'];
    find('進捗率').ReadOnlyField = true;
    const error: Error = await gateway.discover().then(() => new Error('通ってしまった'), e => e as Error);
    for (const part of ['PJ（列がありません）', '担当者（列の型', '工程（同じ名前', '状態（選択肢', '進捗率（書き込めない']) {
      expect(error.message).toContain(part);
    }
  });
  it('同名でも種類の違うリストは使わない', async () => {
    const { fake, gateway } = setup();
    fake.list!.template = 101;
    await expect(gateway.discover()).rejects.toMatchObject({ kind: 'schema' });
  });
});

describe('一覧の取得', () => {
  it('利用者・担当者・期限・添付・版を読み取る', async () => {
    const { fake, gateway } = setup();
    fake.add({ title: '備品', status: '進行中', progress: 60, owner: row(A), submitDue: '2026-01-14T08:00:00Z' }, true);
    const { me, tasks, partial } = await load(gateway);
    expect(me).toEqual(A);
    expect(partial).toBe(false);
    expect(tasks[0]).toMatchObject({
      id: 1, etag: '"1"', title: '備品', progress: 60, owner: A, reviewer: undefined, hasAttachments: true,
      submitDue: Date.UTC(2026, 0, 14, 8), reviewDue: undefined
    });
  });
  it('空の状態と進捗率は未着手・0とし、不正な値はIDを示して除く', async () => {
    const { fake, gateway } = setup();
    fake.add({});
    fake.add({ status: '保留' });
    fake.add({ progress: 0.5 });
    const { tasks, invalid } = await load(gateway);
    expect(tasks).toMatchObject([{ id: 1, status: '未着手', progress: 0 }]);
    expect(invalid.map(item => item.id)).toEqual([3, 2]);
  });
  it.each([[500, false], [501, true], [502, true]])('%i件で一部取得の警告は %s（T12）', async (count, partial) => {
    const { fake, gateway } = setup();
    for (let i: number = 0; i < count; i++) fake.add({ title: `業務${i}` });
    const snapshot: ISnapshot = await load(gateway);
    expect(snapshot.partial).toBe(partial);
    expect(snapshot.tasks).toHaveLength(500);
    expect(snapshot.tasks[0].id).toBe(count);
  });
  it.each([[401, 'signin'], [403, 'denied'], [404, 'missing'], [429, 'busy'], [503, 'busy'], [0, 'network'], [500, 'other']])(
    'コード %i を %s として知らせる', async (status, kind) => {
      const { fake, gateway } = setup();
      await gateway.discover();
      fake.fail = () => status;
      await expect(gateway.load()).rejects.toMatchObject({ kind });
    });
  it('一度見つけたリストが404になっても、準備画面には戻さない', async () => {
    const { fake, gateway } = setup();
    await gateway.discover();
    fake.list = undefined;
    await expect(gateway.load()).rejects.toMatchObject({ kind: 'missing' });
    await expect(gateway.discover()).rejects.toMatchObject({ kind: 'missing' });
  });
});

describe('保存と競合（T10）', () => {
  it('GUIDと版を指定し、状態と進捗率だけを部分更新する', async () => {
    const { fake, gateway } = setup();
    fake.add({ report: '元の報告' });
    const { tasks } = await load(gateway);
    await gateway.update(tasks[0], { status: '進行中', progress: 80 });
    const [request] = posts(fake);
    expect(request.path).toBe(`/lists(guid'${LIST_ID}')/items(1)`);
    expect(request.headers).toMatchObject({ 'X-HTTP-Method': 'MERGE', 'IF-MATCH': '"1"' });
    expect(request.body).toEqual({ KrStatus: '進行中', KrProgress: 80 });
    expect((await gateway.load()).tasks[0]).toMatchObject({ progress: 80, report: '元の報告', etag: '"2"' });
  });
  it('古い版の保存を拒否し、先に保存した値を残す', async () => {
    const { fake, gateway } = setup();
    fake.add({ progress: 10 });
    const { tasks } = await load(gateway);
    fake.edit(1, { progress: 50 });
    await expect(gateway.update(tasks[0], { status: '進行中', progress: 80 })).rejects.toMatchObject({ kind: 'conflict' });
    expect(fake.items[0].values.KrProgress).toBe(50);
  });
  it('版がなければ送信しない', async () => {
    const { fake, gateway } = setup();
    fake.add({});
    const { tasks } = await load(gateway);
    await expect(gateway.update({ ...tasks[0], etag: undefined }, { status: '進行中', progress: 1 })).rejects.toMatchObject({ kind: 'conflict' });
    expect(posts(fake)).toEqual([]);
  });
  it('報告内容が1行テキストの列なら、255文字を超える変更を止める', async () => {
    const { fake, gateway } = setup();
    fake.list!.fields.find(f => f.Title === '報告内容')!.TypeAsString = 'Text';
    fake.add({});
    const { tasks } = await load(gateway);
    await expect(gateway.update(tasks[0], { status: '進行中', progress: 1, report: 'あ'.repeat(256) })).rejects.toMatchObject({ kind: 'schema' });
    await gateway.update(tasks[0], { status: '進行中', progress: 1, report: 'あ'.repeat(255) });
    expect(posts(fake)).toHaveLength(1);
  });
});

it('項目フォームのURLは同じリストのIDを指す', async () => {
  const { gateway } = setup();
  await gateway.discover();
  expect(decodeURIComponent(gateway.formUrl('edit', 7)!)).toBe(`${WEB_URL}/Lists/かんりくん/EditForm.aspx?ID=7`);
  expect(decodeURIComponent(gateway.formUrl('new')!)).toBe(`${WEB_URL}/Lists/かんりくん/NewForm.aspx`);
});
