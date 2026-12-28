// 業務リストの定義。基本設計書 第2章に対応する。

export const LIST_TITLE: string = 'かんりくん';
export const MAX_ITEMS: number = 500;
export const REFRESH_MS: number = 20000;
/** 1行テキスト列に保存できる文字数。 */
export const SINGLE_LINE_LIMIT: number = 255;

export type Status = '未着手' | '進行中' | '確認待ち' | '差戻し' | '完了';
export const STATUSES: readonly Status[] = ['未着手', '進行中', '確認待ち', '差戻し', '完了'];
export const KINDS: readonly string[] = ['依頼', '報告'];

export type FieldKey =
  | 'title' | 'project' | 'phase' | 'kind' | 'status' | 'progress'
  | 'submitDue' | 'reviewDue' | 'request' | 'report'
  | 'projectNote' | 'phaseNote' | 'requestNote' | 'reportNote'
  | 'owner' | 'reviewer' | 'cc';

export interface IFieldDefinition {
  key: FieldKey;
  label: string;
  internalName: string;
  /** 既存リストで受け入れる SharePoint の列の型。先頭を新規作成に使う。 */
  types: readonly string[];
  /** Field 要素に追加する属性。 */
  attributes?: string;
  /** Field 要素の中身。 */
  content?: string;
  choices?: readonly string[];
  /** 専用画面から書き込む列。 */
  writable?: boolean;
}

const choiceXml = (choices: readonly string[], initial: string): string =>
  `<Default>${initial}</Default><CHOICES>${choices.map(c => `<CHOICE>${c}</CHOICE>`).join('')}</CHOICES>`;

const MULTI_LINE: Pick<IFieldDefinition, 'types' | 'attributes'> = {
  types: ['Note', 'Text'],
  attributes: 'NumLines="6" RichText="FALSE" AppendOnly="FALSE"'
};
const DATE_TIME: Pick<IFieldDefinition, 'types' | 'attributes'> = {
  types: ['DateTime'],
  attributes: 'Format="DateTime" FriendlyDisplayFormat="Disabled"'
};

export const fieldDefinitions: readonly IFieldDefinition[] = [
  { key: 'title', label: '業務名', internalName: 'Title', types: ['Text'] },
  { key: 'project', label: 'PJ', internalName: 'KrProject', types: ['Text'], attributes: 'MaxLength="255"' },
  { key: 'phase', label: '工程', internalName: 'KrPhase', types: ['Text'], attributes: 'MaxLength="255"' },
  {
    key: 'kind', label: '種別', internalName: 'KrKind', types: ['Choice'], choices: KINDS,
    attributes: 'Required="TRUE" Format="Dropdown" FillInChoice="FALSE"', content: choiceXml(KINDS, '依頼')
  },
  {
    key: 'status', label: '状態', internalName: 'KrStatus', types: ['Choice'], choices: STATUSES, writable: true,
    attributes: 'Required="TRUE" Format="Dropdown" FillInChoice="FALSE"', content: choiceXml(STATUSES, '未着手')
  },
  {
    key: 'progress', label: '進捗率', internalName: 'KrProgress', types: ['Number'], writable: true,
    attributes: 'Required="TRUE" Min="0" Max="100" Decimals="0"', content: '<Default>0</Default>'
  },
  { key: 'submitDue', label: '提出期限', internalName: 'KrSubmitDue', ...DATE_TIME },
  { key: 'reviewDue', label: '確認期限', internalName: 'KrReviewDue', ...DATE_TIME },
  { key: 'request', label: '依頼内容', internalName: 'KrRequest', ...MULTI_LINE },
  { key: 'report', label: '報告内容', internalName: 'KrReport', ...MULTI_LINE, writable: true },
  { key: 'projectNote', label: 'PJ備考', internalName: 'KrProjectNote', ...MULTI_LINE },
  { key: 'phaseNote', label: '工程備考', internalName: 'KrPhaseNote', ...MULTI_LINE },
  { key: 'requestNote', label: '依頼備考', internalName: 'KrRequestNote', ...MULTI_LINE },
  { key: 'reportNote', label: '報告備考', internalName: 'KrReportNote', ...MULTI_LINE },
  { key: 'owner', label: '担当者', internalName: 'KrOwner', types: ['User'], attributes: 'UserSelectionMode="PeopleOnly"' },
  { key: 'reviewer', label: '確認者', internalName: 'KrReviewer', types: ['User'], attributes: 'UserSelectionMode="PeopleOnly"' },
  { key: 'cc', label: 'CC', internalName: 'KrCC', types: ['UserMulti'], attributes: 'UserSelectionMode="PeopleOnly" Mult="TRUE"' }
];

/** 列を作成するための XML。標準のタイトル列は改称だけなので対象外。 */
export function fieldXml(field: IFieldDefinition): string {
  const name: string = field.internalName;
  const open: string = `<Field Type="${field.types[0]}" Name="${name}" StaticName="${name}" DisplayName="${field.label}"`
    + (field.attributes ? ` ${field.attributes}` : '');
  return field.content ? `${open}>${field.content}</Field>` : `${open} />`;
}

export interface IPerson {
  id: number;
  name: string;
}

export interface ITask {
  id: number;
  /** 取得時の版。ないときは状態を変更できない。 */
  etag?: string;
  title: string;
  project: string;
  phase: string;
  kind: string;
  status: Status;
  progress: number;
  /** 期限はエポックミリ秒。 */
  submitDue?: number;
  reviewDue?: number;
  request: string;
  report: string;
  owner?: IPerson;
  reviewer?: IPerson;
  hasAttachments: boolean;
}

export interface IInvalidRow {
  id: number;
  reason: string;
}

export interface ISnapshot {
  me: IPerson;
  tasks: ITask[];
  /** 状態や進捗率が不正で、一覧に出せない項目。 */
  invalid: IInvalidRow[];
  /** 500件を超え、一部だけを取得した。 */
  partial: boolean;
}

export interface ITaskChange {
  status: Status;
  progress: number;
  /** 変更があるときだけ指定する。 */
  report?: string;
}
