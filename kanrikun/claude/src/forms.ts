// 業務の登録・編集と、添付・コメントの画面。Teams 版では Lists の項目フォームが担当する部分。
import { h, icon, type Child } from '../../teams/src/component/dom';
import type { FormKind } from '../../teams/src/component/gateway';
import { dayKey, formatDateTime, formatTime } from '../../teams/src/component/rules';
import { KINDS } from '../../teams/src/component/spec';
import type { IProfile } from './platform';
import { save as saveFile } from './save';
import { FILE_LIMIT, TEXT_LIMIT, type IComment, type IEdit, type IFile, type IRecord, type Store } from './store';

export interface IFormDraft { form: FormKind; id?: number; values: Record<string, string> }

const TEXTS = [['request', '依頼内容'], ['projectNote', 'PJ備考'], ['phaseNote', '工程備考'], ['requestNote', '依頼備考'], ['reportNote', '報告備考']] as const;
const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,application/pdf,.csv,.txt,.md,.json';
const local = (at: number | null): string => at === null ? '' : `${dayKey(at)}T${formatTime(at)}`;
const messageOf = (error: unknown): string => error instanceof Error ? error.message : '予期しないエラーが発生しました。';
const sizeOf = (bytes: number): string => bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

export class Forms {
  private _current: { draft: IFormDraft; read(): Record<string, string> } | undefined;

  public constructor(private readonly _root: HTMLElement, private readonly _store: Store) {}

  /** 入力途中の内容。ページが更新されたときに戻すために使う。 */
  public draft(): IFormDraft | undefined {
    return this._current && { ...this._current.draft, values: this._current.read() };
  }

  public open(form: FormKind, id?: number, values?: Record<string, string>): Promise<string | undefined> {
    return new Promise(done => {
      const message = h('div', { class: 'kr-banner', 'data-kind': 'error', role: 'alert', hidden: true });
      const body = h('div', { class: 'kr-dialog-body' }, h('p', { class: 'kr-hint' }, '読み込んでいます。'));
      const title = { new: '業務を追加', edit: '業務を編集', view: '添付・コメント' }[form];
      const state = { busy: false, dirty: false, stop: (): void => undefined };
      const finish = (result?: string): void => {
        state.stop();
        this._current = undefined;
        dialog.close();
        dialog.remove();
        done(result);
      };
      const show = (...content: Child[]): void => {
        message.replaceChildren(...content.filter(Boolean) as Node[]);
        message.hidden = false;
        message.scrollIntoView({ block: 'nearest' });
      };
      const close = (): void => {
        if (state.busy) return;
        if (!state.dirty) return finish();
        show('保存していない入力があります。', h('div', {},
          h('button', { class: 'kr-button', type: 'button', onclick: () => finish() }, '入力を破棄して閉じる')));
      };
      const dialog = h('dialog', { class: 'kr-dialog', 'aria-labelledby': 'kr-form-title' },
        h('div', { class: 'kr-dialog-head' },
          h('div', {}, id !== undefined && h('p', { class: 'kr-meta' }, `#${id}`), h('h2', { id: 'kr-form-title' }, title)),
          h('button', { class: 'kr-button kr-square', type: 'button', 'aria-label': '閉じる', onclick: close }, icon('close'))),
        body) as HTMLDialogElement;
      dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
      dialog.addEventListener('input', () => { state.dirty = true; });
      this._root.append(dialog);
      dialog.showModal();

      const context = { body, message, state, show, finish, values };
      (form === 'view' ? this._view(id!, context) : this._edit(id, context)).catch(error => {
        body.replaceChildren(message);
        show(messageOf(error));
      });
    });
  }

  private async _edit(id: number | undefined, { body, message, state, show, finish, values }: IContext): Promise<void> {
    const [record, members] = await Promise.all([id === undefined ? undefined : this._store.read(id), this._store.members()]);
    // 途中の入力を戻す場合は、書き始めたときの版と照合する。
    const rev = values?.rev ?? record?.rev ?? '';
    const start = (key: keyof IRecord): string => values?.[key] ?? String(record?.[key] ?? '');
    const people = new Map(members.map(person => [person.id, person.name]));
    const chosen = [record?.owner ?? '', record?.reviewer ?? '', ...(record?.cc ?? [])];
    for (const [key, name] of await this._store.names(chosen)) people.set(key, name);

    const field = (label: string, control: HTMLElement, hint?: string): HTMLElement =>
      h('label', {}, h('span', { class: 'kr-label' }, label), control, hint && h('span', { class: 'kr-hint' }, hint));
    const text = (key: 'title' | 'project' | 'phase'): HTMLInputElement =>
      h('input', { class: 'kr-field kr-wide', type: 'text', maxlength: 255, name: key, value: start(key), autocomplete: 'off' }) as HTMLInputElement;
    const area = (key: typeof TEXTS[number][0]): HTMLTextAreaElement => {
      const control = h('textarea', { class: 'kr-field', maxlength: TEXT_LIMIT, name: key, rows: key === 'request' ? 5 : 2 }) as HTMLTextAreaElement;
      control.value = start(key);
      return control;
    };
    const date = (key: 'submitDue' | 'reviewDue'): HTMLInputElement => h('input', {
      class: 'kr-field kr-wide', type: 'datetime-local', name: key, max: '9999-12-31T23:59', value: values?.[key] ?? local(record?.[key] ?? null)
    }) as HTMLInputElement;
    const select = (name: string): HTMLSelectElement => h('select', { class: 'kr-field', name }) as HTMLSelectElement;

    const title = text('title');
    const project = text('project');
    const phase = text('phase');
    const kind = select('kind');
    kind.append(...KINDS.map(value => h('option', { value }, value)));
    kind.value = start('kind') || KINDS[0];
    const submitDue = date('submitDue');
    const reviewDue = date('reviewDue');
    const areas = new Map(TEXTS.map(([key]) => [key, area(key)]));

    // 人
    const owner = select('owner');
    const reviewer = select('reviewer');
    const ccBox = h('div', { class: 'kr-checks' });
    let cc = new Set<string>(values?.cc?.split(' ').filter(Boolean) ?? record?.cc ?? []);
    const drawPeople = (): void => {
      for (const control of [owner, reviewer]) {
        const value = control.options.length ? control.value : start(control.name as 'owner' | 'reviewer');
        control.replaceChildren(h('option', { value: '' }, '未設定'), ...Array.from(people, ([key, name]) => h('option', { value: key }, name)));
        control.value = value;
      }
      ccBox.replaceChildren(...Array.from(people, ([key, name]) => {
        const box = h('input', { type: 'checkbox', onchange: () => { if (box.checked) cc.add(key); else cc.delete(key); } }) as HTMLInputElement;
        box.checked = cc.has(key);
        return h('label', {}, box, h('span', {}, name));
      }));
    };
    drawPeople();
    const found = h('div', { class: 'kr-buttons' });
    const search = h('input', {
      class: 'kr-field kr-wide', type: 'search', placeholder: '氏名の一部', autocomplete: 'off',
      oninput: event => {
        event.stopPropagation();
        const query = search.value.trim();
        if (!query) return found.replaceChildren();
        this._store.search(query).then((hits: IProfile[]) => {
          if (search.value.trim() !== query) return;
          const others = hits.filter(hit => !people.has(hit.id));
          found.replaceChildren(...(others.length ? others.map(hit => h('button', {
            class: 'kr-button', type: 'button',
            onclick: () => { people.set(hit.id, hit.name); drawPeople(); search.value = ''; found.replaceChildren(); }
          }, icon('plus'), hit.name)) : [h('span', { class: 'kr-hint' }, '追加できる人は見つかりませんでした。')]));
        }).catch(() => undefined);
      }
    }) as HTMLInputElement;

    // 添付
    let kept: IFile[] = [...(record?.files ?? [])];
    let added: File[] = [];
    const files = h('ul', { class: 'kr-files' });
    const drawFiles = (): void => {
      const line = (name: string, size: number, remove: () => void): HTMLElement => h('li', {}, h('span', {}, `${name}（${sizeOf(size)}）`),
        h('button', { class: 'kr-button', type: 'button', 'aria-label': `${name}を外す`, onclick: () => { remove(); state.dirty = true; drawFiles(); } }, '外す'));
      files.replaceChildren(...kept.map(file => line(file.name, file.size, () => { kept = kept.filter(item => item !== file); })),
        ...added.map(file => line(file.name, file.size, () => { added = added.filter(item => item !== file); })));
    };
    drawFiles();
    const picker = h('input', {
      type: 'file', multiple: true, accept: this._store.shared ? undefined : ACCEPT, class: 'kr-field',
      onchange: () => { added.push(...Array.from(picker.files ?? [])); picker.value = ''; drawFiles(); }
    }) as HTMLInputElement;

    const read = (): Record<string, string> => ({
      rev, title: title.value, project: project.value, phase: phase.value, kind: kind.value, submitDue: submitDue.value, reviewDue: reviewDue.value,
      owner: owner.value, reviewer: reviewer.value, cc: Array.from(cc).join(' '),
      ...Object.fromEntries(Array.from(areas, ([key, control]) => [key, control.value]))
    });
    this._current = { draft: { form: id === undefined ? 'new' : 'edit', id, values: {} }, read };
    if (values) state.dirty = true;

    const save = h('button', { class: 'kr-button kr-primary', type: 'submit' }, id === undefined ? '登録する' : '保存する') as HTMLButtonElement;
    const run = async (work: () => Promise<string>): Promise<void> => {
      if (state.busy) return;
      state.busy = true;
      message.hidden = true;
      const controls = Array.from(form.elements).filter(control => !(control as HTMLButtonElement).disabled) as HTMLButtonElement[];
      for (const control of controls) control.disabled = true;
      try {
        finish(await work());
      } catch (error) {
        for (const control of controls) control.disabled = false;
        show(messageOf(error));
      } finally {
        state.busy = false;
      }
    };
    const submit = (): void => {
      const input = read();
      const at = (value: string): number | null => value ? Date.parse(`${value}:00+09:00`) : null;
      const waiting = record?.status === '確認待ち';
      const problem = !input.title.trim() ? '業務名を入力してください。'
        : !submitDue.validity.valid || !reviewDue.validity.valid ? '期限は日付と時刻の両方を入力してください。'
          : waiting && (!input.reviewer || !input.reviewDue) ? '確認待ちの業務では、確認者と確認期限を空にできません。'
            : kept.length + added.length > FILE_LIMIT ? `添付は1業務${FILE_LIMIT}件までです。` : '';
      if (problem) return show(problem);
      run(async () => {
        const uploaded: IFile[] = [];
        try {
          for (const file of added) uploaded.push(await this._store.upload(file));
          const edit: IEdit = {
            title: input.title.trim(), project: input.project.trim(), phase: input.phase.trim(), kind: input.kind,
            submitDue: at(input.submitDue), reviewDue: at(input.reviewDue), request: input.request,
            projectNote: input.projectNote, phaseNote: input.phaseNote, requestNote: input.requestNote, reportNote: input.reportNote,
            owner: input.owner, reviewer: input.reviewer, cc: Array.from(cc), files: [...kept, ...uploaded]
          };
          if (id === undefined) return `業務 #${await this._store.add(edit)} を登録しました`;
          await this._store.edit(id, rev, edit);
        } catch (error) {
          // 保存できたか不明なときは、業務から参照されている可能性があるので添付を残す。
          if ((error as { kind?: string }).kind !== 'network') await this._store.discard(uploaded);
          throw error;
        }
        await this._store.discard(record!.files.filter(file => !kept.includes(file)));
        return '業務を保存しました';
      }).catch(() => undefined);
    };
    const remove = h('button', {
      class: 'kr-button', type: 'button', onclick: () => show(`「${record!.title}」を、添付とコメントも含めて削除します。元に戻せません。`, h('div', {},
        h('button', {
          class: 'kr-button', type: 'button',
          onclick: () => { run(async () => { await this._store.remove(id!, rev); return '業務を削除しました'; }).catch(() => undefined); }
        }, '削除する')))
    }, '業務を削除');

    const form = h('form', { class: 'kr-form', novalidate: true, onsubmit: event => { event.preventDefault(); submit(); } },
      field('業務名（必須）', title),
      h('div', { class: 'kr-pair' }, field('PJ', project), field('工程', phase)),
      field('種別', kind),
      field('依頼内容', areas.get('request')!),
      h('div', { class: 'kr-pair' }, field('担当者', owner), field('提出期限（日本時間）', submitDue)),
      h('div', { class: 'kr-pair' }, field('確認者', reviewer), field('確認期限（日本時間）', reviewDue)),
      h('fieldset', { class: 'kr-set' }, h('legend', { class: 'kr-label' }, 'CC'), ccBox),
      ...(this._store.shared ? [h('p', { class: 'kr-hint' }, '候補の人は、画面の一番上の「人を追加」で登録します。')] : [
        field('候補にいない人を探す', search, '候補には、このページを開いたことのある人が出ます。選んでも閲覧権限は付かず、通知も届きません。'), found]),
      h('details', { open: TEXTS.slice(1).some(([key]) => areas.get(key)!.value) }, h('summary', {}, '備考'),
        h('div', { class: 'kr-form' }, ...TEXTS.slice(1).map(([key, label]) => field(label, areas.get(key)!)))),
      h('fieldset', { class: 'kr-set' }, h('legend', { class: 'kr-label' }, '添付'), files, this._store.canAttach
        ? h('label', {}, h('span', { class: 'kr-hint' }, this._store.shared ? '添付も共有フォルダに保存します。'
          : '画像、PDF、動画（MP4・WebM）、CSV、テキスト。1件32MBまで。Excel・Word・PowerPoint は PDF にしてください。'), picker)
        : h('p', { class: 'kr-hint' }, '現在の権限では添付を追加できません。')),
      h('div', { class: 'kr-buttons' }, save, record && remove)) as HTMLFormElement;
    body.replaceChildren(message, form);
    if (!values) title.focus();
  }

  private async _view(id: number, { body, message, state, show, values }: IContext): Promise<void> {
    const record = await this._store.read(id);
    const names = await this._store.names([...record.cc, record.createdBy, record.updatedBy]);
    const now = Date.now();
    const block = (label: string, value: string): Child => value
      && h('section', {}, h('h3', { class: 'kr-label' }, label), h('p', { class: 'kr-text' }, value));
    const list = h('ul', { class: 'kr-comments' }, h('li', { class: 'kr-hint' }, '読み込んでいます。'));
    const input = h('textarea', { class: 'kr-field', maxlength: TEXT_LIMIT, rows: 3 }) as HTMLTextAreaElement;
    input.value = values?.comment ?? '';
    state.dirty = !!input.value;
    input.addEventListener('input', event => { event.stopPropagation(); state.dirty = !!input.value.trim(); });
    const send = h('button', { class: 'kr-button kr-primary', type: 'submit' }, 'コメントする') as HTMLButtonElement;
    const post = async (): Promise<void> => {
      const text = input.value.trim();
      if (!text || state.busy) return;
      state.busy = send.disabled = input.readOnly = true;
      message.hidden = true;
      try {
        await this._store.comment(id, text);
        input.value = '';
        state.dirty = false;
      } catch (error) {
        show(messageOf(error));
      }
      state.busy = send.disabled = input.readOnly = false;
    };
    let turn = 0;
    const draw = async (comments: IComment[]): Promise<void> => {
      const mine = ++turn;
      const people = await this._store.names(comments.map(comment => comment.by));
      if (mine !== turn) return;
      list.replaceChildren(...(comments.length ? comments.map(comment => h('li', {},
        h('p', { class: 'kr-meta' }, `${people.get(comment.by)}　${formatDateTime(comment.at, now)}`), h('p', { class: 'kr-text' }, comment.text)))
        : [h('li', { class: 'kr-hint' }, 'まだコメントはありません。')]));
    };
    const failed = (): void => show('コメントを読み込めませんでした。開き直してください。');

    body.replaceChildren(message,
      h('section', {}, h('h3', { class: 'kr-label' }, '添付'), record.files.length
        ? h('ul', { class: 'kr-files' }, ...record.files.map(file => h('li', {},
          h('a', {
            href: this._store.shared ? '#' : `/_blob/${encodeURIComponent(file.id)}`, target: '_blank', rel: 'noopener',
            onclick: this._store.shared ? event => {
              event.preventDefault();
              this._store.readFile(file.id).then(blob => saveFile(blob, file.name)).catch(error => show(messageOf(error)));
            } : undefined
          }, file.name), h('span', { class: 'kr-hint' }, sizeOf(file.size)))))
        : h('p', { class: 'kr-hint' }, '添付はありません。「業務を編集」から追加できます。')),
      h('section', {}, h('h3', { class: 'kr-label' }, 'コメント'), list),
      h('form', { class: 'kr-form', onsubmit: event => { event.preventDefault(); post().catch(failed); } },
        h('label', {}, h('span', { class: 'kr-label' }, 'コメントを書く'), input), h('div', { class: 'kr-buttons' }, send)),
      ...[
        block('CC', record.cc.map(key => names.get(key)).join('、')),
        block('PJ備考', record.projectNote), block('工程備考', record.phaseNote), block('依頼備考', record.requestNote), block('報告備考', record.reportNote)
      ].filter(Boolean) as Node[],
      h('p', { class: 'kr-hint' }, `登録　${names.get(record.createdBy)}　${formatDateTime(record.createdAt, now)}　／　更新　${names.get(record.updatedBy)}　${formatDateTime(record.updatedAt, now)}`));
    state.stop = this._store.watchComments(id, comments => { draw(comments).catch(failed); }, failed);
    this._current = { draft: { form: 'view', id, values: {} }, read: () => ({ comment: input.value }) };
  }
}

interface IContext {
  body: HTMLElement;
  message: HTMLElement;
  state: { busy: boolean; dirty: boolean; stop(): void };
  show(...content: Child[]): void;
  finish(result?: string): void;
  values?: Record<string, string>;
}
