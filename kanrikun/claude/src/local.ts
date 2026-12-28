// 配布用HTMLの保存先。開いた人のブラウザ（IndexedDB）だけに保存し、外部とは通信しない。
import type { IAssets, IClaude, IDb, IDocs, IProfile, IQuery, IUser } from './platform';

type Data = Record<string, unknown>;
interface IStoredFile { name: string; blob: Blob }
interface IBackup { format: 'kanrikun'; version: 1; docs: [string, Data][]; files: { id: string; name: string; type: string; data: string }[] }

const done = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const base64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const TEXTS = ['rev', 'title', 'project', 'phase', 'kind', 'status', 'request', 'report', 'projectNote', 'phaseNote', 'requestNote', 'reportNote',
  'owner', 'reviewer', 'createdBy', 'updatedBy'];
const isText = (value: unknown): boolean => typeof value === 'string';
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 8e15;

/** 読み込むファイルは他人が作ったものかもしれないので、形を確かめてから使う。 */
function validDoc(path: string, data: Data): boolean {
  if (!data || typeof data !== 'object') return false;
  if (path === 'meta/counter') return Number.isInteger(data.next) && Number(data.next) > 0;
  if (/^members\/[\w-]+$/.test(path)) return isText(data.name);
  if (/^tasks\/\d+\/comments\/[\w-]+$/.test(path)) return isText(data.by) && isText(data.text) && isNumber(data.at);
  return /^tasks\/[1-9]\d{0,8}$/.test(path) && TEXTS.every(key => isText(data[key]))
    && ['progress', 'createdAt', 'updatedAt'].every(key => isNumber(data[key]))
    && ['submitDue', 'reviewDue'].every(key => data[key] === null || isNumber(data[key]))
    && Array.isArray(data.cc) && data.cc.every(isText)
    && Array.isArray(data.files) && data.files.every((file: Data) => file && isText(file.id) && isText(file.name) && isNumber(file.size));
}

export class LocalClaude implements IClaude {
  private readonly _listeners = new Set<() => void>();
  public meId: string = '';

  private constructor(private readonly _idb: IDBDatabase) {}

  public static async open(): Promise<LocalClaude> {
    const request = indexedDB.open('kanrikun', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('docs');
      request.result.createObjectStore('files');
    };
    return new LocalClaude(await done(request));
  }

  public use(name: 'db'): Promise<IDb>;
  public use(name: 'user'): Promise<IUser>;
  public use(name: 'assets'): Promise<IAssets>;
  public async use(name: 'db' | 'user' | 'assets'): Promise<IDb | IUser | IAssets> {
    return { db: this._db, user: this._user, assets: this._assets }[name];
  }

  public async people(): Promise<IProfile[]> {
    return (await this._list('members')).map(([id, data]) => ({ id, name: String(data.name) }));
  }

  public async addPerson(name: string): Promise<string> {
    const id = crypto.randomUUID();
    await this._write('docs', store => store.put({ name }, `members/${id}`));
    return id;
  }

  public async backup(): Promise<Blob> {
    const store = this._idb.transaction('docs').objectStore('docs');
    const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
    const saved = this._idb.transaction('files').objectStore('files');
    const [ids, files] = await Promise.all([done(saved.getAllKeys()), done(saved.getAll() as IDBRequest<IStoredFile[]>)]);
    const content: IBackup = {
      format: 'kanrikun', version: 1, docs: keys.map((key, i) => [String(key), values[i] as Data]),
      files: await Promise.all(files.map(async ({ name, blob }, i) => ({ id: String(ids[i]), name, type: blob.type, data: await base64(blob) })))
    };
    return new Blob([JSON.stringify(content)], { type: 'application/json' });
  }

  /** 内容をすべて確かめ終えてから、まとめて置き換える。 */
  public async restore(text: string): Promise<void> {
    let files: [string, IStoredFile][];
    let content: IBackup;
    try {
      content = JSON.parse(text) as IBackup;
      if (content.format !== 'kanrikun' || content.version !== 1 || !content.docs.every(([path, data]) => validDoc(path, data))) throw new Error();
      files = content.files.map(({ id, name, type, data }) => {
        if (![id, name, type, data].every(isText)) throw new Error();
        return [id, { name, blob: new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type }) }];
      });
    } catch {
      throw new Error('かんりくんで書き出したファイルではないか、内容が壊れています。今の業務は変更していません。');
    }
    // 番号の記録が欠けていても、既存の業務に上書きしないようにする。
    const last = Math.max(0, ...content.docs.map(([path]) => Number(/^tasks\/(\d+)$/.exec(path)?.[1] ?? 0)));
    const next = Math.max(last + 1, Number(content.docs.find(([path]) => path === 'meta/counter')?.[1].next ?? 1));
    await this._write(['docs', 'files'], (docs, saved) => {
      docs.clear();
      saved.clear();
      for (const [path, data] of content.docs) docs.put(data, path);
      docs.put({ next }, 'meta/counter');
      for (const [id, file] of files) saved.put(file, id);
    });
  }

  private async _write(names: string | string[], change: (...stores: IDBObjectStore[]) => void): Promise<void> {
    const transaction = this._idb.transaction(names, 'readwrite');
    try {
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = transaction.onerror = () => reject(transaction.error);
        change(...([] as string[]).concat(names).map(name => transaction.objectStore(name)));
      });
    } catch (error) {
      throw { code: (error as DOMException | null)?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable' };
    }
    for (const listener of this._listeners) listener();
  }

  private async _list(path: string): Promise<[string, Data][]> {
    const store = this._idb.transaction('docs').objectStore('docs');
    const range = IDBKeyRange.bound(`${path}/`, `${path}/\uffff`);
    const [keys, values] = await Promise.all([done(store.getAllKeys(range)), done(store.getAll(range) as IDBRequest<Data[]>)]);
    return keys.map((key, i): [string, Data] => [String(key).slice(path.length + 1), values[i]]).filter(([id]) => !id.includes('/'));
  }

  private _query(path: string, order?: string, sign: number = 1, count: number = Infinity): IQuery {
    const get = async (): Promise<IDocs> => {
      const rows = await this._list(path);
      if (order) rows.sort(([, a], [, b]) => (Number(a[order]) - Number(b[order])) * sign);
      return {
        docs: rows.slice(0, count).map(([id, data]) => ({ id, exists: true, data: () => data })),
        metadata: { fromCache: false, hasPendingWrites: false }
      };
    };
    return {
      get,
      orderBy: (field, direction) => this._query(path, field, direction === 'desc' ? -1 : 1, count),
      limit: value => this._query(path, order, sign, value),
      onSnapshot: (next, failed) => {
        const send = (): void => { get().then(next, () => failed({ code: 'unavailable' })); };
        this._listeners.add(send);
        send();
        return () => { this._listeners.delete(send); };
      }
    };
  }

  private readonly _db: IDb = {
    collection: path => this._query(path),
    doc: path => ({
      get: async () => {
        const data = await done(this._idb.transaction('docs').objectStore('docs').get(path) as IDBRequest<Data | undefined>);
        return { id: path.split('/').pop()!, exists: !!data, data: () => data };
      },
      set: data => this._write('docs', store => store.put(data, path)),
      delete: () => this._write('docs', store => store.delete(path)),
      acquire: async () => ({ acquired: true })
    })
  };

  private readonly _user: IUser = {
    me: async () => ({ id: this.meId, name: (await this.people()).find(one => one.id === this.meId)?.name ?? '' }),
    can: async () => true,
    profiles: async () => Object.fromEntries((await this.people()).map(one => [one.id, one])),
    search: async () => []
  };

  private readonly _assets: IAssets = {
    upload: async blob => {
      const id = crypto.randomUUID();
      await this._write('files', store => store.put({ name: (blob as File).name, blob }, id));
      return { id };
    },
    delete: id => this._write('files', store => store.delete(id)),
    read: async id => (await done(this._idb.transaction('files').objectStore('files').get(id) as IDBRequest<IStoredFile | undefined>))?.blob
  };
}
