// 配布用HTMLの保存先。Teams のチャネルなどと同期した共有フォルダにファイルとして保存する。
// 同期には数秒から数分かかるため、同じファイルを書き換えると片方の保存が消える。
// そこで保存のたびに新しいファイルを足し、置き換えた版の番号を中に残す。どの版にも置き換えられていない版が最新で、2つ以上あれば同時編集とみなす。
import type { IAssets, IClaude, IDb, IDocs, IProfile, IQuery, IUser } from './platform';

type Data = Record<string, unknown>;
interface IVersion { id: string; path: string; data: Data | null; replaces: string[]; at: number; by: string }
export interface IConflict { path: string; title: string; shown: IVersion; others: IVersion[] }

/** TypeScript の標準の型にまだない部分。 */
export interface IFolder extends FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
}

export const ROOT = 'かんりくんデータ';
const RECORDS = '記録';
const FILES = '添付';
const POLL_MS = 10000;
const KEEP_MS = 30 * 24 * 3600000;

const TEXTS = ['rev', 'title', 'project', 'phase', 'kind', 'status', 'request', 'report', 'projectNote', 'phaseNote', 'requestNote', 'reportNote',
  'owner', 'reviewer', 'createdBy', 'updatedBy'];
const isText = (value: unknown): boolean => typeof value === 'string';
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 8e15;

function validData(path: string, data: Data | null): boolean {
  if (data === null) return /^(tasks|members)\//.test(path);
  if (typeof data !== 'object') return false;
  if (/^members\/[\w-]+$/.test(path)) return isText(data.name);
  if (/^tasks\/\d+\/comments\/[\w-]+$/.test(path)) return isText(data.by) && isText(data.text) && isNumber(data.at);
  return /^tasks\/[1-9]\d{0,8}$/.test(path) && TEXTS.every(key => isText(data[key]))
    && ['progress', 'createdAt', 'updatedAt'].every(key => isNumber(data[key]))
    && ['submitDue', 'reviewDue'].every(key => data[key] === null || isNumber(data[key]))
    && Array.isArray(data.cc) && data.cc.every(isText)
    && Array.isArray(data.files) && data.files.every((file: Data) => file && isText(file.id) && isText(file.name) && isNumber(file.size));
}

const validVersion = (value: IVersion): boolean => !!value && [value.id, value.path, value.by].every(isText) && isNumber(value.at)
  && Array.isArray(value.replaces) && value.replaces.every(isText) && validData(value.path, value.data);

async function child(folder: FileSystemDirectoryHandle, name: string): Promise<IFolder | undefined> {
  try {
    return await folder.getDirectoryHandle(name) as IFolder;
  } catch (error) {
    if ((error as DOMException).name === 'NotFoundError') return undefined;
    throw error;
  }
}

async function put(folder: FileSystemDirectoryHandle, name: string, content: Blob | string): Promise<void> {
  const file = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await file.write(content);
  await file.close();
}

/** 共有先で使えない文字を除き、長すぎる名前を縮める。拡張子は残す。 */
function safeName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|#%~&\x00-\x1f]/g, '_').replace(/[. ]+$/, '') || 'file';
  const dot = clean.lastIndexOf('.');
  const extension = dot > 0 ? clean.slice(dot).slice(0, 12) : '';
  return clean.slice(0, dot > 0 ? dot : undefined).slice(0, 50) + extension;
}

export class SharedClaude implements IClaude {
  public meId: string = '';
  /** 同期の途中か、壊れていて読めないファイルの数。 */
  public unreadable: number = 0;
  private readonly _byFile = new Map<string, IVersion>();
  private readonly _listeners = new Set<() => void>();
  private _scanning: Promise<void> = Promise.resolve();
  private _timer = 0;

  private constructor(private readonly _records: IFolder, private readonly _files: IFolder) {}

  /** 選んだフォルダにデータがなく、create でもなければ undefined を返す。 */
  public static async open(folder: IFolder, create: boolean): Promise<SharedClaude | undefined> {
    let root = await child(folder, RECORDS) ? folder : await child(folder, ROOT);
    if (!root && !create) return undefined;
    root ??= await folder.getDirectoryHandle(ROOT, { create: true }) as IFolder;
    const make = (name: string): Promise<IFolder> => root!.getDirectoryHandle(name, { create: true }) as Promise<IFolder>;
    return new SharedClaude(await make(RECORDS), await make(FILES));
  }

  public use(name: 'db'): Promise<IDb>;
  public use(name: 'user'): Promise<IUser>;
  public use(name: 'assets'): Promise<IAssets>;
  public async use(name: 'db' | 'user' | 'assets'): Promise<IDb | IUser | IAssets> {
    return { db: this._db, user: this._user, assets: this._assets }[name];
  }

  /** 使う人を切り替えるとき、前の画面への通知を止める。 */
  public release(): void {
    this._listeners.clear();
  }

  public onChange(listener: () => void): void {
    this._listeners.add(listener);
    if (!this._timer) {
      this._timer = window.setInterval(() => { if (!document.hidden) this.scan().catch(() => undefined); }, POLL_MS);
    }
  }

  public people(): IProfile[] {
    return this._list('members').map(([id, data]) => ({ id, name: String(data.name) })).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  }

  public async addPerson(name: string): Promise<string> {
    const id = crypto.randomUUID();
    await this._add(`members/${id}`, { name }, []);
    return id;
  }

  public conflicts(): IConflict[] {
    const paths = new Set(Array.from(this._byFile.values(), version => version.path));
    return Array.from(paths).filter(path => /^tasks\/\d+$/.test(path)).flatMap(path => {
      const [shown, ...others] = this._latest(path);
      return others.length ? [{ path, title: String((shown.data ?? others[0].data)?.title ?? ''), shown, others }] : [];
    });
  }

  /** 同時に保存された版から1つを選び、残りを置き換え済みにする。 */
  public async settle(conflict: IConflict, chosen: IVersion): Promise<void> {
    const data = chosen.data && { ...chosen.data, rev: crypto.randomUUID() };
    // 選んでいる間に届いた版は巻き込まず、もう一度選んでもらう。
    const known = new Set([conflict.shown, ...conflict.others].flatMap(version => [version.id, ...version.replaces]));
    await this._add(conflict.path, data, Array.from(known));
  }

  /** フォルダを読み直す。同じ名前のファイルは中身が変わらないので、新しいものだけを読む。 */
  public scan(): Promise<void> {
    const next = this._scanning.catch(() => undefined).then(async () => {
      const found = new Set<string>();
      const fresh: [string, FileSystemFileHandle][] = [];
      for await (const [name, handle] of this._records.entries()) {
        if (handle.kind !== 'file' || !name.endsWith('.json')) continue;
        found.add(name);
        if (!this._byFile.has(name)) fresh.push([name, handle as FileSystemFileHandle]);
      }
      let changed = false;
      let unreadable = 0;
      const read = async (): Promise<void> => {
        for (let item = fresh.pop(); item; item = fresh.pop()) {
          try {
            const version = JSON.parse(await (await item[1].getFile()).text()) as IVersion;
            if (!validVersion(version)) throw new Error();
            this._byFile.set(item[0], version);
            changed = true;
          } catch { unreadable++; }
        }
      };
      await Promise.all(Array.from({ length: 16 }, read));
      for (const name of Array.from(this._byFile.keys())) {
        if (!found.has(name)) { this._byFile.delete(name); changed = true; }
      }
      if (unreadable !== this.unreadable) changed = true;
      this.unreadable = unreadable;
      if (changed) this._notify();
    });
    this._scanning = next;
    return next;
  }

  private _notify(): void {
    for (const listener of Array.from(this._listeners)) listener();
  }

  private _versions(path: string): [string, IVersion][] {
    return Array.from(this._byFile).filter(([, version]) => version.path === path);
  }

  /** 置き換えられていない版。削除より内容のある版、古い版より新しい版を先に並べ、どの端末でも同じ順にする。 */
  private _latest(path: string, versions: IVersion[] = this._versions(path).map(([, version]) => version)): IVersion[] {
    const replaced = new Set(versions.flatMap(version => version.replaces));
    // 同期ソフトが複製したファイルは、中の番号が同じなので1つに数える。
    const unique = new Map(versions.filter(version => !replaced.has(version.id)).map(version => [version.id, version]));
    return Array.from(unique.values()).sort((a, b) =>
      Number(!a.data) - Number(!b.data) || b.at - a.at || (a.id < b.id ? 1 : -1));
  }

  private _list(path: string): [string, Data][] {
    const groups = new Map<string, IVersion[]>();
    for (const version of Array.from(this._byFile.values())) {
      if (!version.path.startsWith(`${path}/`) || version.path.slice(path.length + 1).includes('/')) continue;
      groups.set(version.path, [...groups.get(version.path) ?? [], version]);
    }
    return Array.from(groups).flatMap(([key, versions]): [string, Data][] => {
      const data = this._latest(key, versions)[0]?.data;
      return data ? [[key.slice(path.length + 1), data]] : [];
    });
  }

  private async _add(path: string, data: Data | null, replaces: string[]): Promise<void> {
    const old = this._versions(path).filter(([, version]) => replaces.includes(version.id));
    const at = Math.max(Date.now(), ...old.map(([, version]) => version.at + 1));
    const version: IVersion = { id: crypto.randomUUID(), path, data, replaces, at, by: this.meId };
    const [kind, number, isComment] = path.split('/');
    const label = kind === 'members' ? 'member' : `${isComment ? 'comment' : 'task'}-${number}`;
    const name = `${label}-${at}-${version.id.slice(0, 8)}.json`;
    await put(this._records, name, JSON.stringify(version));
    this._byFile.set(name, version);
    // 置き換え済みの版は30日間残す。
    for (const [file, { at: saved }] of old) {
      if (saved < Date.now() - KEEP_MS) await this._records.removeEntry(file).catch(() => undefined);
    }
    this._notify();
  }

  private _query(path: string, order?: string, sign: number = 1, count: number = Infinity): IQuery {
    const read = (): IDocs => {
      const rows = this._list(path);
      if (order) rows.sort(([, a], [, b]) => (Number(a[order]) - Number(b[order])) * sign);
      return {
        docs: rows.slice(0, count).map(([id, data]) => ({ id, exists: true, data: () => data })),
        metadata: { fromCache: false, hasPendingWrites: false }
      };
    };
    return {
      get: async () => { await this.scan(); return read(); },
      orderBy: (field, direction) => this._query(path, field, direction === 'desc' ? -1 : 1, count),
      limit: value => this._query(path, order, sign, value),
      onSnapshot: next => {
        const send = (): void => next(read());
        this.onChange(send);
        Promise.resolve().then(send);
        return () => { this._listeners.delete(send); };
      }
    };
  }

  /** 連番は同期を待つ間に重なるので、使われていない6桁を選ぶ。 */
  private _freeNumber(): number {
    const used = new Set(Array.from(this._byFile.values(), version => version.path.split('/')[1]));
    for (;;) {
      const value = 100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000;
      if (!used.has(String(value))) return value;
    }
  }

  private readonly _db: IDb = {
    collection: path => this._query(path),
    doc: path => {
      if (path === 'meta/counter') {
        return {
          get: async () => { await this.scan(); const next = this._freeNumber(); return { id: 'counter', exists: true, data: () => ({ next }) }; },
          set: async () => undefined, delete: async () => undefined, acquire: async () => ({ acquired: true })
        };
      }
      // 読んだ時点の版だけを置き換える。その後に届いた版は、同時編集として残る。
      let seen: string[] = [];
      return {
        get: async () => {
          await this.scan();
          const [shown, ...others] = this._latest(path);
          seen = this._versions(path).map(([, version]) => version.id).filter(id => !others.some(other => other.id === id));
          const data = shown?.data ?? undefined;
          return { id: path.split('/').pop()!, exists: !!data, data: () => data };
        },
        set: data => this._add(path, data as Data, seen),
        delete: async () => {
          if (!path.includes('/comments/')) return this._add(path, null, seen);
          for (const [name] of this._versions(path)) await this._records.removeEntry(name);
        },
        acquire: async () => ({ acquired: true })
      };
    }
  };

  private readonly _user: IUser = {
    me: async () => ({ id: this.meId, name: this.people().find(one => one.id === this.meId)?.name ?? '' }),
    can: async () => true,
    profiles: async () => Object.fromEntries(this.people().map(one => [one.id, one])),
    search: async () => []
  };

  private readonly _assets: IAssets = {
    upload: async blob => {
      const id = `${crypto.randomUUID().slice(0, 13)}_${safeName((blob as File).name)}`;
      await put(this._files, id, blob);
      return { id };
    },
    delete: id => this._files.removeEntry(id),
    read: async id => {
      try {
        return await (await this._files.getFileHandle(id)).getFile();
      } catch { return undefined; }
    }
  };
}
