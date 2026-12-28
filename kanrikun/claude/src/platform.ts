// Claude のページが提供する機能のうち、ここで使う部分の型。
export interface IDoc { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
export interface IDocs { docs: IDoc[]; metadata: { fromCache: boolean; hasPendingWrites: boolean } }
export interface IDocRef {
  get(): Promise<IDoc>;
  set(data: object): Promise<void>;
  delete(): Promise<void>;
  acquire(options: { holder: string; ttlMs: number }): Promise<{ acquired: boolean; expiresAt?: string }>;
}
export interface IQuery {
  orderBy(field: string, direction: 'asc' | 'desc'): IQuery;
  limit(count: number): IQuery;
  get(): Promise<IDocs>;
  onSnapshot(next: (docs: IDocs) => void, error: (e: { code: string }) => void): () => void;
}
export interface IDb { doc(path: string): IDocRef; collection(path: string): IQuery }
export interface IProfile { id: string; name: string }
export interface IUser {
  me(): Promise<{ id: string | null; name: string }>;
  can(name: string): Promise<boolean | null>;
  profiles(ids: string[]): Promise<Record<string, IProfile>>;
  search(query: string): Promise<IProfile[]>;
}
export interface IAssets {
  upload(blob: Blob, options: { type?: string }): Promise<{ id: string }>;
  delete(id: string): Promise<unknown>;
  /** 配布用HTMLだけにある。Claude では /_blob/ のURLで開く。 */
  read?(id: string): Promise<Blob | undefined>;
}
export interface IClaude {
  use(name: 'db'): Promise<IDb | null>;
  use(name: 'user'): Promise<IUser | null>;
  use(name: 'assets'): Promise<IAssets | null>;
  hot?: { data?: unknown; ready?(start: (data: unknown) => void): void; snapshot?(read: () => unknown): void };
}
