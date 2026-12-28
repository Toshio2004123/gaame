// テストとプレビュー用の模擬 SharePoint。配布物には含めない。
// 実装が使う REST API の範囲だけを再現し、想定外の要求には400を返す。
import type { IResponse, ITransport } from '../component/gateway';
import { fieldDefinitions, LIST_TITLE, type FieldKey, type IPerson } from '../component/spec';

export const WEB_URL: string = 'https://example.sharepoint.com/sites/kanri';
export const LIST_ID: string = '11111111-2222-3333-4444-555555555555';

type Row = Record<string, unknown>;

export interface IFakeField {
  Title: string;
  InternalName: string;
  EntityPropertyName: string;
  TypeAsString: string;
  ReadOnlyField: boolean;
  RichText?: boolean;
  Choices?: string[];
}

export interface IFakeItem {
  id: number;
  version: number;
  modified: number;
  attachments: boolean;
  values: Row;
}

export interface IRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: Row;
}

const field = (Title: string, InternalName: string, TypeAsString: string): IFakeField =>
  ({ Title, InternalName, EntityPropertyName: InternalName, TypeAsString, ReadOnlyField: TypeAsString === 'Computed' });

export class FakeSharePoint {
  public list: { fields: IFakeField[]; title: string; template: number; settings: Row } | undefined;
  public items: IFakeItem[] = [];
  public readonly requests: IRequest[] = [];
  /** 値を入れると、条件に合う要求にその状態コードを返す。0は通信断。 */
  public fail: ((request: IRequest) => number | undefined) | undefined;
  /** 応答を遅らせたいときに差し替える。 */
  public delay: ((request: IRequest) => Promise<void>) | undefined;
  private _clock: number = 0;

  public createList(): void {
    this._newList({ Title: LIST_TITLE, BaseTemplate: 100 });
    for (const definition of fieldDefinitions) {
      if (definition.key === 'title') this._renameTitle(definition.label);
      else {
        this.list!.fields.push({
          ...field(definition.label, definition.internalName, definition.types[0]),
          Choices: definition.choices && [...definition.choices]
        });
      }
    }
  }

  public add(values: Partial<Record<FieldKey, unknown>>, attachments: boolean = false): IFakeItem {
    const row: Row = {};
    for (const definition of fieldDefinitions) row[definition.internalName] = values[definition.key];
    const item: IFakeItem = { id: this.items.length + 1, version: 1, modified: ++this._clock, attachments, values: row };
    this.items.push(item);
    return item;
  }

  /** 項目フォームなど、専用画面の外での編集に当たる。 */
  public edit(id: number, values: Partial<Record<FieldKey, unknown>>): void {
    const item: IFakeItem = this.items.filter(i => i.id === id)[0];
    for (const definition of fieldDefinitions) {
      if (definition.key in values) item.values[definition.internalName] = values[definition.key];
    }
    this._touch(item);
  }

  public as(user: IPerson): ITransport {
    return {
      get: (url, headers) => this._handle(user, { method: 'GET', path: this._path(url), headers }),
      post: (url, headers, body) =>
        this._handle(user, { method: 'POST', path: this._path(url), headers, body: JSON.parse(body) as Row })
    };
  }

  private _path(url: string): string {
    if (url.indexOf(`${WEB_URL}/_api/web`) !== 0) throw new Error(`サイト外への要求: ${url}`);
    return decodeURIComponent(url.slice(`${WEB_URL}/_api/web`.length));
  }

  private _touch(item: IFakeItem): void {
    item.version++;
    item.modified = ++this._clock;
  }

  private _newList(settings: Row): void {
    this.list = {
      title: String(settings.Title), template: Number(settings.BaseTemplate), settings,
      fields: [
        field('タイトル', 'Title', 'Text'),
        field('タイトル', 'LinkTitle', 'Computed'),
        field('ID', 'ID', 'Counter'),
        field('更新日時', 'Modified', 'DateTime')
      ]
    };
  }

  private _renameTitle(title: string): void {
    for (const f of this.list!.fields) if (/Title$/.test(f.InternalName)) f.Title = title;
  }

  private async _handle(user: IPerson, request: IRequest): Promise<IResponse> {
    this.requests.push(request);
    if (this.delay) await this.delay(request);
    const failure: number | undefined = this.fail?.(request);
    if (failure === 0) throw new TypeError('Failed to fetch');
    const [status, body] = failure ? [failure, {}] : this._respond(user, request);
    return {
      ok: status < 400, status,
      headers: { get: () => null },
      json: () => Promise.resolve(JSON.parse(JSON.stringify(body)))
    };
  }

  private _respond(user: IPerson, { method, path, headers, body }: IRequest): [number, Row] {
    const at: number = path.indexOf('?');
    const route: string = at < 0 ? path : path.slice(0, at);
    const query: string = at < 0 ? '' : path.slice(at + 1);
    const listRoute: string = `/lists(guid'${LIST_ID}')`;

    if (method === 'GET' && route === '/currentuser') return [200, { Id: user.id, Title: user.name }];
    if (method === 'GET' && route === `/lists/getbytitle('${LIST_TITLE}')`) {
      if (this.list?.title !== LIST_TITLE) return [404, {}];
      return [200, {
        Id: LIST_ID, BaseTemplate: this.list.template, RootFolder: { ServerRelativeUrl: '/sites/kanri/Lists/かんりくん' }
      }];
    }
    if (method === 'POST' && route === '/lists') {
      if (this.list) return [500, {}];
      this._newList(body!);
      return [201, { Id: LIST_ID }];
    }
    if (!this.list) return [404, {}];
    if (method === 'GET' && route === `${listRoute}/fields`) return [200, { value: this.list.fields }];
    if (method === 'GET' && route === `${listRoute}/items`) return this._items(query);
    if (method === 'POST' && route === `${listRoute}/fields/getbyinternalnameortitle('Title')`) {
      this._renameTitle(String(body!.Title));
      return [204, {}];
    }
    if (method === 'POST' && route === `${listRoute}/fields/createfieldasxml`) {
      const xml: string = String((body!.parameters as Row).SchemaXml);
      const attribute = (name: string): string => xml.split(` ${name}="`)[1].split('"')[0];
      const choices: string[] = xml.split('<CHOICE>').slice(1).map(part => part.split('<')[0]);
      this.list.fields.push({ ...field(attribute('DisplayName'), attribute('Name'), attribute('Type')), Choices: choices });
      return [201, {}];
    }
    const id: RegExpExecArray | null = /\/items\((\d+)\)$/.exec(route);
    if (method === 'POST' && id && headers['X-HTTP-Method'] === 'MERGE') {
      const item: IFakeItem | undefined = this.items.filter(i => i.id === Number(id[1]))[0];
      if (!item) return [404, {}];
      if (headers['IF-MATCH'] !== `"${item.version}"`) return [412, {}];
      for (const key of Object.keys(body!)) {
        if (!this.list.fields.some(f => f.EntityPropertyName === key)) return [400, {}];
        item.values[key] = body![key];
      }
      this._touch(item);
      return [204, {}];
    }
    return [400, {}];
  }

  private _items(query: string): [number, Row] {
    const options: Record<string, string> = {};
    for (const part of query.split('&')) options[part.split('=')[0]] = part.slice(part.indexOf('=') + 1);
    const known: string[] = ['Id', 'Attachments', ...this.list!.fields.map(f => f.EntityPropertyName)];
    const expanded: string[] = options.$expand.split(',');
    const selected: string[] = options.$select.split(',');
    if (selected.some(s => !known.includes(s.split('/')[0]) || (s.includes('/') && !expanded.includes(s.split('/')[0])))) {
      return [400, {}];
    }
    if (options.$orderby !== 'Modified desc,Id desc') return [400, {}];
    const top: number = Number(options.$top);
    const sorted: IFakeItem[] = [...this.items].sort((a, b) => b.modified - a.modified || b.id - a.id);
    const value: Row[] = sorted.slice(0, top).map(item => {
      const row: Row = { 'odata.etag': `"${item.version}"` };
      for (const s of selected) row[s.split('/')[0]] = item.values[s.split('/')[0]] ?? null;
      row.Id = item.id;
      row.Attachments = item.attachments;
      return row;
    });
    return [200, sorted.length > top ? { value, 'odata.nextLink': 'next' } : { value }];
  }
}
