// SharePoint REST API との通信。基本設計書 第5章に対応する。接続先は表示中のサイトに限る。
import {
  fieldDefinitions, fieldXml, LIST_TITLE, MAX_ITEMS, SINGLE_LINE_LIMIT, STATUSES,
  type FieldKey, type IInvalidRow, type IPerson, type ISnapshot, type ITask, type ITaskChange, type Status
} from './spec';

/** SPHttpClient の応答のうち、ここで使う部分。 */
export interface IResponse {
  ok: boolean;
  status: number;
  // eslint-disable-next-line @rushstack/no-new-null -- 標準の Headers と同じ形
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

export interface ITransport {
  get(url: string, headers: Record<string, string>): Promise<IResponse>;
  post(url: string, headers: Record<string, string>, body: string): Promise<IResponse>;
}

export type ErrorKind = 'signin' | 'denied' | 'missing' | 'conflict' | 'busy' | 'network' | 'schema' | 'other';

export class GatewayError extends Error {
  public constructor(
    public readonly kind: ErrorKind,
    message: string,
    public readonly retryAfterMs: number = 0
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

export type FormKind = 'new' | 'edit' | 'view';

interface IListInfo {
  id: string;
  rootUrl: string;
  /** 列ごとの API のプロパティ名。 */
  names: Record<FieldKey, string>;
  /** 報告内容の列が1行テキストの場合の上限。 */
  reportLimit?: number;
}

interface IFieldInfo {
  Title: string;
  InternalName: string;
  EntityPropertyName: string;
  TypeAsString: string;
  ReadOnlyField: boolean;
  RichText?: boolean;
  Choices?: string[];
}

type Row = Record<string, unknown>;

const HEADERS: Record<string, string> = {
  // 版（odata.etag）を受け取るため minimalmetadata を指定する。
  'Accept': 'application/json;odata=minimalmetadata',
  'Content-Type': 'application/json;odata=nometadata',
  // SPHttpClient の既定値（4.0）を外し、上の odata 指定を有効にする。
  'odata-version': ''
};

const FORM_PAGES: Record<FormKind, string> = { new: 'NewForm.aspx', edit: 'EditForm.aspx', view: 'DispForm.aspx' };

function errorFor(status: number, retryAfterMs: number): GatewayError {
  switch (status) {
    case 401: return new GatewayError('signin', 'サインインの有効期限が切れました。ページを開き直してサインインしてください。');
    case 403: return new GatewayError('denied', 'この操作に必要な権限がありません。サイト所有者に確認してください。');
    case 404: return new GatewayError('missing', '対象のリストまたは業務が見つかりません。削除されたか、閲覧権限が外れた可能性があります。');
    case 409:
    case 412: return new GatewayError('conflict', 'ほかの人が先に更新しました。最新の内容を開き直し、変更を確認してから入力してください。');
    case 429:
    case 503: return new GatewayError('busy', 'SharePoint が混み合っています。時間を置いてからもう一度お試しください。', retryAfterMs);
    default: return new GatewayError('other', `SharePoint との通信でエラーが発生しました（コード ${status}）。`);
  }
}

const text = (value: unknown): string => value === null || value === undefined ? '' : String(value);

function person(value: unknown): IPerson | undefined {
  const row: Row | undefined = value as Row | undefined;
  return row && typeof row.Id === 'number' && row.Id > 0 ? { id: row.Id, name: text(row.Title) || `ID ${row.Id}` } : undefined;
}

function time(value: unknown): number | undefined {
  const at: number = value ? Date.parse(String(value)) : NaN;
  return isNaN(at) ? undefined : at;
}

export class Gateway {
  private _list: IListInfo | undefined;
  /** 一度でも見つけた後の404は、未作成ではなく削除や権限の問題として扱う。 */
  private _found: boolean = false;
  private readonly _webUrl: string;

  public constructor(webUrl: string, private readonly _transport: ITransport) {
    this._webUrl = webUrl.replace(/\/+$/, '');
  }

  /** 報告内容の文字数の上限。制限がなければ undefined。 */
  public get reportLimit(): number | undefined {
    return this._list?.reportLimit;
  }

  public get listUrl(): string | undefined {
    return this._list && this._absolute(this._list.rootUrl);
  }

  public formUrl(form: FormKind, id?: number): string | undefined {
    if (!this._list) return undefined;
    return this._absolute(`${this._list.rootUrl}/${FORM_PAGES[form]}`) + (id === undefined ? '' : `?ID=${id}`);
  }

  /** リストを特定して列を照合する。リストがまだなければ false。 */
  public async discover(): Promise<boolean> {
    if (this._list) return true;
    let info: Row;
    try {
      info = await this._get(`/lists/getbytitle('${encodeURIComponent(LIST_TITLE)}')`
        + '?$select=Id,BaseTemplate,RootFolder/ServerRelativeUrl&$expand=RootFolder');
    } catch (error) {
      if (!this._found && error instanceof GatewayError && error.kind === 'missing') return false;
      throw error;
    }
    this._found = true;
    const rootUrl: string = text((info.RootFolder as Row | undefined)?.ServerRelativeUrl);
    if (info.BaseTemplate !== 100 || !info.Id || !rootUrl) {
      throw new GatewayError('schema', `「${LIST_TITLE}」という名前の別のリストがあります。所有者がリストの用途を確認してください。`);
    }
    const id: string = String(info.Id);
    const fields: Row = await this._get(`/lists(guid'${id}')/fields?$filter=Hidden eq false`);
    this._list = { id, rootUrl, ...this._mapFields(fields.value as IFieldInfo[]) };
    return true;
  }

  /** 空のリストを作る。同名のリストがあれば何もせずに止める。 */
  public async create(): Promise<void> {
    if (await this.discover()) {
      throw new GatewayError('conflict', `「${LIST_TITLE}」リストは既にあります。画面を更新してください。`);
    }
    const created: Row = await this._post('/lists', {
      Title: LIST_TITLE, BaseTemplate: 100, EnableAttachments: true, EnableVersioning: true
    });
    this._found = true;
    const fields: string = `/lists(guid'${text(created.Id)}')/fields`;
    try {
      for (const field of fieldDefinitions) {
        if (field.key === 'title') {
          await this._post(`${fields}/getbyinternalnameortitle('Title')`, { Title: field.label }, '*');
        } else {
          // 8: Name を内部名に使う、16: 既定のビューに追加する
          await this._post(`${fields}/createfieldasxml`, { parameters: { SchemaXml: fieldXml(field), Options: 24 } });
        }
      }
    } catch (error) {
      const detail: string = error instanceof Error ? error.message : '';
      throw new GatewayError('schema',
        `リストの作成が途中で止まりました。自動では削除しません。所有者が「${LIST_TITLE}」リストの列を確認してください。${detail}`);
    }
    await this.discover();
  }

  /** 利用者と業務を取得する。先に discover を呼ぶこと。 */
  public async load(): Promise<ISnapshot> {
    const list: IListInfo = this._requireList();
    const name: Record<FieldKey, string> = list.names;
    const people: string[] = [name.owner, name.reviewer];
    const columns: string[] = [
      'Id', 'Attachments', name.title, name.project, name.phase, name.kind, name.status, name.progress,
      name.submitDue, name.reviewDue, name.request, name.report,
      ...people.map(p => `${p}/Id`), ...people.map(p => `${p}/Title`)
    ];
    try {
      const [user, page] = await Promise.all([
        this._get('/currentuser?$select=Id,Title'),
        this._get(`/lists(guid'${list.id}')/items?$select=${columns.join(',')}&$expand=${people.join(',')}`
          + `&$orderby=Modified desc,Id desc&$top=${MAX_ITEMS + 1}`)
      ]);
      const me: IPerson | undefined = person(user);
      if (!me) throw new GatewayError('signin', 'サインイン中の利用者を確認できません。ページを開き直してください。');
      const rows: Row[] = page.value as Row[];
      const tasks: ITask[] = [];
      const invalid: IInvalidRow[] = [];
      for (const row of rows.slice(0, MAX_ITEMS)) {
        const result: ITask | IInvalidRow = this._mapRow(row, name);
        if ('reason' in result) invalid.push(result); else tasks.push(result);
      }
      const more: boolean = !!(page['odata.nextLink'] || page['@odata.nextLink']);
      return { me, tasks, invalid, partial: rows.length > MAX_ITEMS || more };
    } catch (error) {
      // 列やリストが変わった可能性があるので、次の取得では特定からやり直す。
      this._list = undefined;
      throw error;
    }
  }

  /** 取得時の版と一致するときだけ保存する。 */
  public async update(task: ITask, change: ITaskChange): Promise<void> {
    const list: IListInfo = this._requireList();
    if (!task.etag) {
      throw new GatewayError('conflict', '業務の版を確認できないため保存できません。画面を更新して開き直してください。');
    }
    const body: Row = { [list.names.status]: change.status, [list.names.progress]: change.progress };
    if (change.report !== undefined) {
      if (list.reportLimit && change.report.length > list.reportLimit) {
        throw new GatewayError('schema',
          `報告内容の列が1行テキストのため、${list.reportLimit}文字までしか保存できません。所有者に列の見直しを依頼してください。`);
      }
      body[list.names.report] = change.report;
    }
    await this._post(`/lists(guid'${list.id}')/items(${task.id})`, body, task.etag);
  }

  private _requireList(): IListInfo {
    if (!this._list) throw new GatewayError('missing', 'リストを確認できていません。画面を更新してください。');
    return this._list;
  }

  private _absolute(serverRelativeUrl: string): string {
    return new URL(this._webUrl).origin + encodeURI(serverRelativeUrl).replace(/#/g, '%23').replace(/\?/g, '%3F');
  }

  /** 表示名が一致する列を優先し、なければ内部名で照合する。 */
  private _mapFields(all: IFieldInfo[]): Pick<IListInfo, 'names' | 'reportLimit'> {
    // 業務名の列を改称すると、リンク用の計算列も同じ表示名になるため除く。
    const fields: IFieldInfo[] = all.filter(field => field.TypeAsString !== 'Computed');
    const names: Partial<Record<FieldKey, string>> = {};
    const problems: string[] = [];
    let reportLimit: number | undefined;
    for (const definition of fieldDefinitions) {
      const byTitle: IFieldInfo[] = fields.filter(field => field.Title === definition.label);
      const matches: IFieldInfo[] = byTitle.length ? byTitle
        : fields.filter(field => field.InternalName === definition.internalName);
      const field: IFieldInfo | undefined = matches[0];
      if (!field) {
        problems.push(`${definition.label}（列がありません）`);
      } else if (matches.length > 1) {
        problems.push(`${definition.label}（同じ名前の列が複数あります）`);
      } else if (!definition.types.includes(field.TypeAsString)) {
        problems.push(`${definition.label}（列の型が違います）`);
      } else if (definition.choices?.some(choice => !field.Choices?.includes(choice))) {
        problems.push(`${definition.label}（選択肢が足りません）`);
      } else if (definition.writable && field.ReadOnlyField) {
        problems.push(`${definition.label}（書き込めない列です）`);
      } else if ((definition.key === 'request' || definition.key === 'report') && field.RichText) {
        problems.push(`${definition.label}（書式なしのテキストに変更してください）`);
      } else {
        names[definition.key] = field.EntityPropertyName;
        if (definition.key === 'report' && field.TypeAsString === 'Text') reportLimit = SINGLE_LINE_LIMIT;
      }
    }
    const used: string[] = Object.values(names) as string[];
    if (new Set(used).size !== used.length) problems.push('複数の項目が同じ列に対応しています');
    if (problems.length) {
      throw new GatewayError('schema', `「${LIST_TITLE}」リストの列が設計と一致しません。所有者が確認してください。${problems.join('、')}`);
    }
    return { names: names as Record<FieldKey, string>, reportLimit };
  }

  private _mapRow(row: Row, name: Record<FieldKey, string>): ITask | IInvalidRow {
    const id: number = Number(row.Id);
    const status: string = text(row[name.status]) || '未着手';
    if (!(STATUSES as readonly string[]).includes(status)) return { id, reason: `状態「${status}」は使えません` };
    const progress: number = Number(row[name.progress] ?? 0);
    if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
      return { id, reason: `進捗率「${text(row[name.progress])}」は使えません` };
    }
    return {
      id,
      etag: text(row['odata.etag'] ?? row['@odata.etag']) || undefined,
      title: text(row[name.title]).trim() || '（業務名なし）',
      project: text(row[name.project]),
      phase: text(row[name.phase]),
      kind: text(row[name.kind]),
      status: status as Status,
      progress,
      submitDue: time(row[name.submitDue]),
      reviewDue: time(row[name.reviewDue]),
      request: text(row[name.request]),
      report: text(row[name.report]),
      owner: person(row[name.owner]),
      reviewer: person(row[name.reviewer]),
      hasAttachments: row.Attachments === true
    };
  }

  private _get(path: string): Promise<Row> {
    return this._send(() => this._transport.get(`${this._webUrl}/_api/web${path}`, HEADERS),
      '通信できませんでした。接続を確認してからもう一度お試しください。');
  }

  /** etag を渡すと既存データの部分更新（MERGE）になる。 */
  private _post(path: string, body: Row, etag?: string): Promise<Row> {
    const headers: Record<string, string> = etag === undefined ? HEADERS
      : { ...HEADERS, 'X-HTTP-Method': 'MERGE', 'IF-MATCH': etag };
    return this._send(() => this._transport.post(`${this._webUrl}/_api/web${path}`, headers, JSON.stringify(body)),
      '通信が切れたため、保存できたか確認できません。画面を更新し、最新の値を確認してから入力してください。');
  }

  private async _send(request: () => Promise<IResponse>, failure: string): Promise<Row> {
    let response: IResponse;
    try {
      response = await request();
    } catch {
      throw new GatewayError('network', failure);
    }
    if (!response.ok) {
      const seconds: number = Number(response.headers.get('Retry-After'));
      throw errorFor(response.status, seconds > 0 ? seconds * 1000 : 0);
    }
    if (response.status === 204) return {};
    try {
      return await response.json() as Row;
    } catch {
      throw new GatewayError('network', failure);
    }
  }
}

/** 画面が使う保存先の機能。Lists 以外の保存先もこの形に合わせる。 */
export type IGateway = Pick<Gateway, 'discover' | 'create' | 'load' | 'update' | 'formUrl' | 'listUrl' | 'reportLimit'>;
