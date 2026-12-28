// Claude のデータベースと添付保管庫への保存。Teams 版の gateway.ts に当たる。
import { GatewayError, type IGateway } from '../../teams/src/component/gateway';
import { MAX_ITEMS, STATUSES, type IPerson, type ISnapshot, type ITask, type ITaskChange } from '../../teams/src/component/spec';
import type { IAssets, IClaude, IDb, IDoc, IDocRef, IProfile, IUser } from './platform';

export const TEXT_LIMIT = 10000;
export const FILE_LIMIT = 30;

export interface IFile { id: string; name: string; size: number }

/** 1業務の保存内容。人は ID だけを保存し、氏名は表示のたびに調べる。 */
export interface IRecord {
  rev: string;
  title: string;
  project: string;
  phase: string;
  kind: string;
  status: string;
  progress: number;
  submitDue: number | null;
  reviewDue: number | null;
  request: string;
  report: string;
  projectNote: string;
  phaseNote: string;
  requestNote: string;
  reportNote: string;
  owner: string;
  reviewer: string;
  cc: string[];
  files: IFile[];
  createdAt: number;
  createdBy: string;
  updatedAt: number;
  updatedBy: string;
}

export type IEdit = Omit<IRecord, 'rev' | 'status' | 'progress' | 'report' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>;
export interface IComment { id: string; by: string; at: number; text: string }

const CONFLICT = 'ほかの人が先に更新しました。必要な入力を控えてから、開き直してください。';
const UNKNOWN = '通信が切れたため、保存できたか確認できません。最新の内容を開き直して確認してください。';
const wait = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

function failure(error: unknown, writing: boolean): GatewayError {
  if (error instanceof GatewayError) return error;
  switch ((error as { code?: string } | undefined)?.code) {
    case 'invalid_argument':
      return writing ? new GatewayError('denied', '保存する権限がないか、内容が大きすぎます。ページの所有者に確認してください。')
        : new GatewayError('denied', '業務を読み取れませんでした。ページの所有者に確認してください。');
    case 'quota_exceeded': return new GatewayError('other', '保存できる容量を超えました。所有者が不要な業務を整理してください。');
    case 'resource_exhausted': return new GatewayError('busy', '操作が集中しています。少し待ってからもう一度お試しください。', 30000);
    case 'revoked':
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed': return new GatewayError('denied', '保存先に接続できなくなりました。ページを開き直してください。');
    default: return new GatewayError('network', writing ? UNKNOWN : '保存先に接続できませんでした。通信を確認してください。');
  }
}

export class Store implements IGateway {
  public readonly listUrl = undefined;
  public readonly reportLimit = TEXT_LIMIT;
  private _db!: IDb;
  private _user!: IUser;
  private _assets: IAssets | null = null;
  private _me!: IProfile;
  private _ready: Promise<void> | undefined;
  /** 画面側は人を数値で扱うため、この表示中だけの番号を割り当てる。 */
  private readonly _numbers = new Map<string, number>();
  private readonly _holder = crypto.randomUUID();

  /** local は、開いた人のブラウザだけに保存する配布用HTMLかどうか。 */
  public constructor(private readonly _claude: IClaude, public readonly local: boolean = false) {}

  public get me(): IProfile { return this._me; }
  public get canAttach(): boolean { return !!this._assets; }

  public formUrl(): undefined { return undefined; }
  public create(): Promise<void> { return Promise.resolve(); }

  public async discover(): Promise<boolean> {
    this._ready ??= this._connect();
    try {
      await this._limit(this._ready, false, 30000);
    } catch (error) {
      // 時間切れなら同じ接続を待ち続け、拒否された場合だけやり直す。
      if (failure(error, false).kind !== 'network') this._ready = undefined;
      throw failure(error, false);
    }
    return true;
  }

  private async _connect(): Promise<void> {
    const [db, user] = await Promise.all([this._claude.use('db'), this._claude.use('user')]);
    const me = await user?.me();
    if (!db || !user || !me?.id) {
      throw new GatewayError('signin', '保存先に接続できません。Claude にログインし、共有された権限のあるアカウントで開き直してください。');
    }
    if (await user.can('data.write') === false) {
      throw new GatewayError('denied', 'このページを使う権限がありません。所有者に、共有の権限を「投稿者（Contributor）」以上にするよう依頼してください。');
    }
    this._db = db;
    this._user = user;
    this._me = { id: me.id, name: me.name || '自分' };
    this._assets = await this._claude.use('assets').catch(() => null);
    // 担当者の候補に出すため、使う人の ID を一度だけ記録する。
    const member = db.doc(`members/${me.id}`);
    if (!(await member.get()).exists) await member.set({ joinedAt: Date.now() });
  }

  public async load(): Promise<ISnapshot> {
    const { docs } = await this._limit(this._db.collection('tasks').orderBy('updatedAt', 'desc').limit(MAX_ITEMS + 1).get(), false);
    const rows = docs.slice(0, MAX_ITEMS).map(doc => [Number(doc.id), doc.data() as unknown as IRecord] as const)
      // 番号を確保しただけで、まだ登録されていないもの
      .filter(([, record]) => record.rev);
    const names = await this.names(rows.flatMap(([, record]) => [record.owner, record.reviewer]));
    const person = (id: string): IPerson | undefined => id ? { id: this._number(id), name: names.get(id)! } : undefined;
    const tasks: ITask[] = [];
    const invalid: ISnapshot['invalid'] = [];
    for (const [id, record] of rows) {
      const status = STATUSES.find(value => value === record.status);
      if (!status || !Number.isInteger(record.progress) || record.progress < 0 || record.progress > 100) {
        invalid.push({ id, reason: '状態または進捗率の値が正しくありません' });
        continue;
      }
      tasks.push({
        id, etag: record.rev, title: record.title, project: record.project, phase: record.phase, kind: record.kind, status,
        progress: record.progress, submitDue: record.submitDue ?? undefined, reviewDue: record.reviewDue ?? undefined,
        request: record.request, report: record.report, owner: person(record.owner), reviewer: person(record.reviewer),
        hasAttachments: record.files.length > 0
      });
    }
    return { me: { id: this._number(this._me.id), name: this._me.name }, tasks, invalid, partial: docs.length > MAX_ITEMS };
  }

  public update(task: ITask, change: ITaskChange): Promise<void> {
    if ((change.report?.length ?? 0) > TEXT_LIMIT) {
      return Promise.reject(new GatewayError('schema', `報告内容は${TEXT_LIMIT}文字以内で入力してください。`));
    }
    return this._replace(task.id, task.etag, record => ({ ...record, ...change }));
  }

  // ---- 登録フォーム ----

  public async read(id: number): Promise<IRecord> {
    const doc = await this._limit(this._db.doc(`tasks/${id}`).get(), false);
    const record = doc.data() as unknown as IRecord | undefined;
    if (!record?.rev) throw new GatewayError('missing', 'この業務は削除されています。');
    return record;
  }

  public async add(edit: IEdit): Promise<number> {
    const now = Date.now();
    const id = await this._takeNumber();
    await this._limit(this._db.doc(`tasks/${id}`).set({
      ...edit, rev: crypto.randomUUID(), status: '未着手', progress: 0, report: '',
      createdAt: now, createdBy: this._me.id, updatedAt: now, updatedBy: this._me.id
    }), true);
    return id;
  }

  public edit(id: number, rev: string, edit: IEdit): Promise<void> {
    return this._replace(id, rev, record => ({ ...record, ...edit }));
  }

  public async remove(id: number, rev: string): Promise<void> {
    const comments = await this._limit(this._db.collection(`tasks/${id}/comments`).get(), false);
    let files: IFile[] = [];
    await this._locked(this._db.doc(`tasks/${id}`), async (ref, doc) => {
      const record = this._current(doc, rev);
      files = record.files;
      await ref.delete();
    });
    for (const comment of comments.docs) await this._db.doc(`tasks/${id}/comments/${comment.id}`).delete().catch(() => undefined);
    await this.discard(files);
  }

  public async upload(file: File): Promise<IFile> {
    const types: Record<string, string> = { csv: 'text/csv', md: 'text/markdown', json: 'application/json', txt: 'text/plain' };
    const type = types[file.name.split('.').pop()!.toLowerCase()];
    try {
      const { id } = await this._assets!.upload(file, type ? { type } : {});
      return { id, name: file.name, size: file.size };
    } catch (error) {
      const { code, message } = (error ?? {}) as { code?: string; message?: string };
      const reason = code === 'too_large' ? '1ファイル32MBまでです。'
        : code === 'unsupported_type' ? `この形式は添付できません。${message ?? ''}`
          : code === 'quota_or_state' ? '添付の保存容量を超えました。' : '時間を置いてからもう一度お試しください。';
      throw new GatewayError('other', `「${file.name}」を添付できませんでした。${reason}`);
    }
  }

  public async readFile(id: string): Promise<Blob> {
    const blob = await this._assets?.read?.(id);
    if (!blob) throw new GatewayError('missing', '添付ファイルが見つかりません。');
    return blob;
  }

  /** どの業務からも参照しなくなった添付を消す。消せなくても業務の保存には影響させない。 */
  public async discard(files: readonly IFile[]): Promise<void> {
    for (const file of files) await this._assets?.delete(file.id).catch(() => undefined);
  }

  // ---- コメント ----

  public watchComments(id: number, next: (comments: IComment[]) => void, failed: () => void): () => void {
    return this._db.collection(`tasks/${id}/comments`).orderBy('at', 'asc').onSnapshot(
      ({ docs }) => next(docs.map(doc => ({ id: doc.id, ...doc.data() }) as IComment)), failed);
  }

  public async comment(id: number, text: string): Promise<void> {
    await this.read(id);
    await this._limit(this._db.doc(`tasks/${id}/comments/${crypto.randomUUID()}`)
      .set({ by: this._me.id, at: Date.now(), text }), true);
  }

  // ---- 人 ----

  public async names(ids: string[]): Promise<Map<string, string>> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    const profiles = unique.length ? await this._limit(this._user.profiles(unique), false) : {};
    return new Map(unique.map(id => [id, id === this._me.id ? this._me.name : profiles[id]?.name || '氏名を表示できない人']));
  }

  /** このページを使ったことがある人。 */
  public async members(): Promise<IProfile[]> {
    const { docs } = await this._limit(this._db.collection('members').limit(1000).get(), false);
    const names = await this.names([this._me.id, ...docs.map(doc => doc.id)]);
    return Array.from(names, ([id, name]) => ({ id, name }));
  }

  public search(query: string): Promise<IProfile[]> { return this._user.search(query); }

  /** ほかの端末での変更を知らせる。 */
  public watch(changed: () => void): void {
    this._db.collection('tasks').orderBy('updatedAt', 'desc').limit(1).onSnapshot(({ metadata }) => {
      if (!metadata.fromCache && !metadata.hasPendingWrites) changed();
    }, () => undefined); // 途切れても、約20秒ごとの取得で更新は続く。
  }

  // ---- 保存の共通処理 ----

  private _number(id: string): number {
    if (!this._numbers.has(id)) this._numbers.set(id, this._numbers.size + 1);
    return this._numbers.get(id)!;
  }

  private _current(doc: IDoc, rev: string | undefined): IRecord {
    const record = doc.data() as unknown as IRecord | undefined;
    if (!record?.rev || !rev || record.rev !== rev) throw new GatewayError('conflict', CONFLICT);
    return record;
  }

  private _replace(id: number, rev: string | undefined, change: (record: IRecord) => IRecord): Promise<void> {
    return this._locked(this._db.doc(`tasks/${id}`), (ref, doc) => ref.set({
      ...change(this._current(doc, rev)), rev: crypto.randomUUID(), updatedAt: Date.now(), updatedBy: this._me.id
    }));
  }

  private async _takeNumber(): Promise<number> {
    let taken = 0;
    await this._locked(this._db.doc('meta/counter'), async (ref, doc) => {
      taken = Number(doc.data()?.next ?? 1);
      await ref.set({ next: taken + 1 });
    });
    return taken;
  }

  /** データベースに取引機能がないため、書く間だけ占有して版を確かめる。 */
  private async _locked(ref: IDocRef, write: (ref: IDocRef, doc: IDoc) => Promise<void>): Promise<void> {
    const started = Date.now();
    for (;;) {
      const lease = await this._limit(ref.acquire({ holder: this._holder, ttlMs: 20000 }), false);
      if (lease.acquired) break;
      if (Date.now() - started > 25000) throw new GatewayError('busy', 'ほかの人が保存中です。少し待ってからもう一度お試しください。');
      await wait(400);
    }
    try {
      const doc = await this._limit(ref.get(), false);
      await this._limit(write(ref, doc), true);
    } finally {
      // 解放する命令がないため、残り時間を最短にする。削除した業務は占有し直さない。
      await ref.get().then(doc => doc.exists ? ref.acquire({ holder: this._holder, ttlMs: 1000 }) : undefined).catch(() => undefined);
    }
  }

  private async _limit<T>(work: Promise<T>, writing: boolean, ms: number = 15000): Promise<T> {
    let timer = 0;
    try {
      return await Promise.race([work, new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('timeout')), ms);
      })]);
    } catch (error) {
      throw failure(error, writing);
    } finally {
      window.clearTimeout(timer);
    }
  }
}
