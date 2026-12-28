// 専用画面。基本設計書 第3～6章の表示と操作を担当する。
import { h, icon, type Child } from './dom';
import { GatewayError, type FormKind, type IGateway } from './gateway';
import * as rules from './rules';
import { LIST_TITLE, MAX_ITEMS, REFRESH_MS, type IPerson, type ISnapshot, type ITask } from './spec';
import { styles } from './styles';

type View = 'list' | 'people' | 'calendar';
type Theme = 'standard' | 'compact' | 'dark';

const THEME_KEY: string = 'kanrikun.theme';
const THEMES: readonly [Theme, string][] = [['standard', '標準'], ['compact', 'コンパクト'], ['dark', 'ダーク']];
const VIEWS: readonly [View, string, string][] = [
  ['list', '業務一覧', 'list'], ['people', '担当者別', 'people'], ['calendar', 'カレンダー', 'calendar']
];
const FILTERS: readonly [rules.Filter, string][] = [
  ['all', 'すべて'], ['mine', '自分の担当'], ['review', '自分の確認待ち'], ['overdue', '期限超過']
];
const ACTION_LABELS: Record<rules.Action, string> = {
  save: '進捗を保存', submit: '確認を依頼', return: '差し戻す', complete: '完了にする'
};
const DONE_MESSAGES: Record<rules.Action, string> = {
  save: '進捗を保存しました', submit: '確認を依頼しました', return: '差し戻しました', complete: '完了にしました'
};

export interface IAppOptions {
  siteTitle: string;
  siteUrl: string;
  /** サイトでリストを作成できる人か。 */
  canManageLists: boolean;
  now?: () => number;
  /**
   * 項目フォームを画面内で開く。省略すると Lists のフォームを別のタブで開く。
   * 保存したら利用者に伝える文を、保存しなければ undefined を返す。
   */
  openForm?: (form: FormKind, id?: number) => Promise<string | undefined>;
}

/** 保存していない詳細画面の入力。 */
export interface IDraft {
  id: number;
  input: rules.ITaskInput;
}

interface IDetail {
  task: ITask;
  dialog: HTMLDialogElement;
  progress?: HTMLInputElement;
  report?: HTMLTextAreaElement;
  message: HTMLElement;
  /** 開いた後に別の更新があり、このままでは保存できない。 */
  stale: boolean;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : '予期しないエラーが発生しました。';

export class KanrikunApp {
  private _view: View = 'list';
  private _filter: rules.Filter = 'all';
  private _query: string = '';
  private _calendarKind: rules.DueKind = 'submit';
  private _month: rules.IMonth;
  private _day: string;

  private _snapshot: ISnapshot | undefined;
  private _loadedAt: number = 0;
  private _error: string | undefined;
  private _setup: boolean = false;
  private _detail: IDetail | undefined;

  private _loading: boolean = false;
  private _writing: boolean = false;
  /** 書込を始めると進み、それより前に始めた取得の結果を捨てる。 */
  private _generation: number = 0;
  private _timer: number | undefined;
  private _toastTimer: number | undefined;
  private _disposed: boolean = false;

  private readonly _now: () => number;
  private readonly _updated: HTMLElement = h('p', { class: 'kr-updated' }, '読み込み中');
  private readonly _bell: HTMLElement;
  private readonly _notices: HTMLElement = h('section', { class: 'kr-notices', id: 'kr-notices', 'aria-label': '期限の通知', hidden: true });
  private readonly _refreshButton: HTMLElement;
  private readonly _links: HTMLElement = h('span', { style: 'display:contents' });
  private readonly _tabs: HTMLElement = h('div', { class: 'kr-tabs', role: 'tablist', 'aria-label': '表示' });
  private readonly _themes: HTMLElement = h('div', { class: 'kr-themes' });
  private readonly _filters: HTMLElement;
  private readonly _chips: HTMLElement = h('div', { class: 'kr-chips', role: 'group', 'aria-label': '絞り込み' });
  private readonly _content: HTMLElement = h('div', { id: 'kr-content', role: 'tabpanel' });
  private readonly _toast: HTMLElement = h('div', { class: 'kr-toast', role: 'status' });

  public constructor(
    private readonly _root: HTMLElement,
    private readonly _gateway: IGateway,
    private readonly _options: IAppOptions
  ) {
    this._now = _options.now ?? Date.now;
    this._month = rules.monthOf(this._now());
    this._day = rules.dayKey(this._now());
    this._bell = h('button', {
      class: 'kr-button kr-bell', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'kr-notices',
      onclick: () => this._toggleNotices(this._notices.hidden)
    });
    this._refreshButton = h('button', { class: 'kr-button', type: 'button', onclick: () => this._refresh() }, icon('refresh'), '更新');
    this._filters = h('div', { class: 'kr-filters' }, this._chips,
      h('label', { class: 'kr-search' }, icon('search'), h('input', {
        type: 'search', placeholder: '業務名・PJ・担当者', 'aria-label': '業務名・PJ・工程・人名・状態・IDで検索', autocomplete: 'off',
        oninput: event => { this._query = (event.target as HTMLInputElement).value; this._renderContent(); }
      })));
  }

  public start(): void {
    this._root.classList.add('kr');
    this._root.replaceChildren(
      h('style', {}, styles),
      h('div', { class: 'kr-main' },
        h('header', { class: 'kr-head' },
          h('div', {},
            h('div', { class: 'kr-brand' }, h('span', { class: 'kr-logo' }, icon('check')), h('h1', {}, 'かんりくん')),
            this._updated),
          h('div', { class: 'kr-actions' }, this._bell, this._refreshButton, this._links, this._notices)),
        h('div', { class: 'kr-bar' }, this._tabs, this._themes),
        this._filters, this._content),
      this._toast);
    this._setTheme(this._savedTheme());
    this._render();
    document.addEventListener('visibilitychange', this._onVisibility);
    window.addEventListener('focus', this._refresh);
    this._root.addEventListener('keydown', this._onKeyDown);
    document.addEventListener('pointerdown', this._onPointerDown);
    this._refresh();
  }

  public dispose(): void {
    this._disposed = true;
    window.clearTimeout(this._timer);
    window.clearTimeout(this._toastTimer);
    document.removeEventListener('visibilitychange', this._onVisibility);
    window.removeEventListener('focus', this._refresh);
    this._root.removeEventListener('keydown', this._onKeyDown);
    document.removeEventListener('pointerdown', this._onPointerDown);
    this._closeDetail();
    this._root.replaceChildren();
    this._root.classList.remove('kr');
  }

  /** 保存先で変更があったときなど、次の自動更新を待たずに取得する。 */
  public refresh(): void {
    if (!document.hidden) this._refresh();
  }

  public draft(): IDraft | undefined {
    const detail: IDetail | undefined = this._detail;
    return detail && this._isDirty(detail) ? { id: detail.task.id, input: this._input(detail) } : undefined;
  }

  /** 控えておいた入力を添えて、業務を開き直す。 */
  public async restore({ id, input }: IDraft): Promise<void> {
    await this._reload();
    const task: ITask | undefined = this._snapshot?.tasks.find(item => item.id === id);
    if (task && !this._detail) this._open(task, input);
  }

  // ---- 取得 ----

  private readonly _refresh = (): void => {
    this._load().catch(error => this._showFailure(error));
  };

  private async _load(): Promise<void> {
    if (this._loading || this._writing || this._disposed) return;
    window.clearTimeout(this._timer);
    const generation: number = ++this._generation;
    const current = (): boolean => generation === this._generation && !this._disposed;
    this._setLoading(true);
    let wait: number = REFRESH_MS;
    try {
      const found: boolean = await this._gateway.discover();
      const snapshot: ISnapshot | undefined = found ? await this._gateway.load() : undefined;
      if (!current()) return;
      this._setup = !found;
      this._snapshot = snapshot;
      this._error = undefined;
      this._loadedAt = this._now();
      this._syncDetail();
      this._render();
    } catch (error) {
      if (!current()) return;
      if (error instanceof GatewayError) wait = Math.max(wait, error.retryAfterMs);
      this._showFailure(error);
    }
    this._setLoading(false);
    this._schedule(wait);
  }

  /** 進行中の取得は古い可能性があるので、新しく取得し直す。 */
  private _reload(): Promise<void> {
    this._setLoading(false);
    return this._load();
  }

  /** 取得に失敗したら、以前の一覧・詳細・通知を消す。 */
  private _showFailure(error: unknown): void {
    if (this._disposed) return;
    this._snapshot = undefined;
    this._setup = false;
    this._error = messageOf(error);
    this._closeDetail();
    this._toggleNotices(false);
    this._render();
  }

  private _setLoading(loading: boolean): void {
    this._loading = loading;
    this._refreshButton.setAttribute('aria-busy', String(loading));
  }

  private _schedule(wait: number): void {
    window.clearTimeout(this._timer);
    // 準備画面では確認中の操作を消さないように、自動では取得しない。
    if (!document.hidden && !this._setup) this._timer = window.setTimeout(this._refresh, wait);
  }

  private readonly _onVisibility = (): void => {
    if (document.hidden) window.clearTimeout(this._timer); else this._refresh();
  };

  private readonly _onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !this._notices.hidden) {
      this._toggleNotices(false);
      this._bell.focus();
    }
  };

  private readonly _onPointerDown = (event: Event): void => {
    const target: Node = event.target as Node;
    if (!this._notices.contains(target) && !this._bell.contains(target)) this._toggleNotices(false);
  };

  // ---- 全体の描画 ----

  private _render(): void {
    const ready: boolean = !!this._snapshot;
    this._updated.textContent = ready ? `${rules.formatTime(this._loadedAt)} 更新`
      : this._error ? '取得できませんでした' : this._setup ? '準備が必要です' : '読み込み中';
    this._updated.dataset.state = this._error ? 'error' : 'ok';
    this._renderNotices();
    this._keepFocus(this._links, () => {
      const list: string | undefined = ready ? this._gateway.listUrl : undefined;
      this._links.replaceChildren(...[
        list && this._link(list, 'open', 'Lists', '', 'link-list'),
        ready && this._formLink('new', 'plus', '業務を追加', 'kr-primary', 'link-add')
      ].filter(Boolean) as Node[]);
    });
    this._keepFocus(this._tabs, () => this._tabs.replaceChildren(...VIEWS.map(([view, label, name]) => h('button', {
      class: 'kr-tab', type: 'button', role: 'tab', 'aria-selected': String(this._view === view), 'aria-controls': 'kr-content',
      'data-focus': `tab-${view}`, onclick: () => { this._view = view; this._render(); }
    }, icon(name), label))));
    this._filters.hidden = !ready;
    this._renderContent();
  }

  private _renderContent(): void {
    const snapshot: ISnapshot | undefined = this._snapshot;
    if (!snapshot) {
      this._content.replaceChildren(this._error ? this._failure(this._error)
        : this._setup ? this._setupPanel() : h('p', { class: 'kr-empty' }, '業務を読み込んでいます。'));
      return;
    }
    const now: number = this._now();
    const { tasks, me } = snapshot;
    this._keepFocus(this._chips, () => this._chips.replaceChildren(...FILTERS.map(([filter, label]) => {
      const count: number = tasks.filter(task => rules.matchesFilter(task, filter, me.id, now)).length;
      return h('button', {
        class: 'kr-chip', type: 'button', 'aria-pressed': String(this._filter === filter), 'data-focus': `filter-${filter}`,
        onclick: () => { this._filter = filter; this._renderContent(); }
      }, label, h('span', { class: 'kr-badge', 'data-alert': filter === 'overdue' && count > 0 }, String(count)));
    })));
    const shown: ITask[] = tasks.filter(task =>
      rules.matchesFilter(task, this._filter, me.id, now) && rules.matchesQuery(task, this._query));
    const body: HTMLElement = this._view === 'calendar' ? this._calendar(shown, now)
      : !shown.length ? h('div', { class: 'kr-card' }, h('p', { class: 'kr-empty' }, tasks.length
        ? '条件に合う業務はありません。' : 'まだ業務がありません。「業務を追加」から登録してください。'))
        : this._view === 'people' ? this._people(shown, now) : this._table(rules.sortTasks(shown), now, true);
    this._keepFocus(this._content, () => this._content.replaceChildren(
      ...this._warnings(snapshot), body,
      h('footer', { class: 'kr-foot' },
        h('span', {}, `${shown.length}件 / ${tasks.length}件　${me.name}`),
        h('span', {}, `日本時間　・　表示中は${REFRESH_MS / 1000}秒ごとに更新`))));
  }

  /** 描き直しても、キーボードの位置を同じ項目に保つ。 */
  private _keepFocus(area: HTMLElement, render: () => void): void {
    const active: Element | null = document.activeElement;
    const key: string | undefined = active && area.contains(active) ? (active as HTMLElement).dataset.focus : undefined;
    render();
    if (key) area.querySelector<HTMLElement>(`[data-focus="${key}"]`)?.focus({ preventScroll: true });
  }

  private _warnings(snapshot: ISnapshot): HTMLElement[] {
    const warnings: HTMLElement[] = [];
    if (snapshot.partial) {
      warnings.push(h('div', { class: 'kr-banner', role: 'status' },
        `業務が${MAX_ITEMS}件を超えたため、更新が新しい${MAX_ITEMS}件だけを表示しています。検索・集計・カレンダー・通知もこの範囲に限ります。`,
        this._gateway.listUrl !== undefined && h('a', { href: this._gateway.listUrl, target: '_blank', rel: 'noopener' }, 'Lists で全件を確認')));
    }
    if (snapshot.invalid.length) {
      warnings.push(h('div', { class: 'kr-banner', 'data-kind': 'error', role: 'status' },
        '値が正しくないため、次の業務は一覧・集計・通知に含めていません。修正してから更新してください。',
        h('ul', {}, ...snapshot.invalid.map(row => h('li', {},
          h('a', { href: this._gateway.formUrl('edit', row.id), target: '_blank', rel: 'noopener' }, `業務ID ${row.id}`), `　${row.reason}`)))));
    }
    return warnings;
  }

  private _failure(message: string): HTMLElement {
    return h('section', { class: 'kr-state', role: 'alert' },
      h('h2', {}, '最新の業務を取得できませんでした'),
      h('p', {}, message),
      h('p', { class: 'kr-hint' }, '古い内容を見たまま操作しないように、以前の表示を消しています。'),
      h('button', { class: 'kr-button kr-primary', type: 'button', onclick: () => this._refresh() }, icon('refresh'), '再読み込み'));
  }

  private _link(url: string, name: string, label: string, extra: string, focus?: string): HTMLElement {
    return h('a', { class: `kr-button ${extra}`, href: url, target: '_blank', rel: 'noopener', 'data-focus': focus }, icon(name), label);
  }

  private _formLink(form: FormKind, name: string, label: string, extra: string, focus?: string, id?: number): HTMLElement {
    const open: IAppOptions['openForm'] = this._options.openForm;
    if (!open) return this._link(this._gateway.formUrl(form, id)!, name, label, extra, focus);
    return h('button', {
      class: `kr-button ${extra}`, type: 'button', 'data-focus': focus,
      onclick: () => { this._runForm(open(form, id), id).catch(error => this._showFailure(error)); }
    }, icon(name), label);
  }

  private async _runForm(form: Promise<string | undefined>, id?: number): Promise<void> {
    const message: string | undefined = await form;
    if (!message || this._disposed) return;
    this._notify(message);
    const detail: IDetail | undefined = this._detail;
    await (detail && detail.task.id === id ? this._reopen(detail) : this._reload());
  }

  private _notify(message: string): void {
    window.clearTimeout(this._toastTimer);
    this._toast.textContent = message;
    this._toastTimer = window.setTimeout(() => { this._toast.textContent = ''; }, 6000);
  }

  // ---- 初回の準備 ----

  private _setupPanel(): HTMLElement {
    const panel: HTMLElement = h('section', { class: 'kr-state' }, h('h2', {}, `「${LIST_TITLE}」リストが見つかりません`));
    if (!this._options.canManageLists) {
      panel.append(h('p', {}, 'まだ準備されていないか、閲覧権限がありません。サイト所有者に確認してください。'));
      return panel;
    }
    const message: HTMLElement = h('div', { class: 'kr-banner', 'data-kind': 'error', role: 'alert', hidden: true });
    const check: HTMLInputElement = h('input', { type: 'checkbox' }) as HTMLInputElement;
    const create: HTMLButtonElement = h('button', {
      class: 'kr-button kr-primary', type: 'button', disabled: true,
      onclick: () => {
        create.disabled = check.disabled = true;
        create.textContent = '作成しています';
        this._create().catch(error => {
          message.textContent = messageOf(error);
          message.hidden = false;
          create.textContent = '作成できませんでした';
        });
      }
    }, '空のリストを作成') as HTMLButtonElement;
    check.addEventListener('change', () => { create.disabled = !check.checked; });
    panel.append(
      h('p', {}, '以前に作成したリストがある場合は、作成せずに名前と権限を確認してください。'),
      h('dl', {},
        h('dt', {}, '保存先のサイト'), h('dd', {}, this._options.siteTitle),
        h('dt', {}, 'URL'), h('dd', {}, this._options.siteUrl),
        h('dt', {}, '見られる人'), h('dd', {}, 'このサイトの権限を引き継ぎます。ゲストや共有リンクの利用者も含まれます。')),
      h('label', {}, check, h('span', {}, '保存先と、このサイトを見られる人を確認しました')),
      message, create);
    return panel;
  }

  private async _create(): Promise<void> {
    await this._gateway.create();
    this._notify('空のリストを作成しました');
    await this._load();
  }

  // ---- 通知 ----

  private _renderNotices(): void {
    const now: number = this._now();
    const notices: rules.INotice[] = this._snapshot
      ? rules.noticesFor(this._snapshot.tasks, this._snapshot.me.id, now) : [];
    if (notices.length) this._bell.dataset.count = String(notices.length); else delete this._bell.dataset.count;
    this._bell.replaceChildren(icon('bell'), '通知', ...(notices.length ? [h('span', { class: 'kr-badge' }, String(notices.length))] : []));
    (this._bell as HTMLButtonElement).disabled = !this._snapshot;
    this._keepFocus(this._notices, () => this._notices.replaceChildren(h('h2', {}, '期限の通知'),
      ...(notices.length ? notices.map(({ task, kind, at, urgency }) => h('button', {
        class: 'kr-notice', type: 'button', 'data-focus': `notice-${task.id}`,
        onclick: () => { this._toggleNotices(false); this._open(task); }
      }, h('span', { class: 'kr-due', 'data-late': urgency === 'overdue' },
        h('span', {}, `${rules.DUE_LABELS[kind]}期限　${rules.URGENCY_LABELS[urgency]}`)),
      h('strong', {}, task.title), h('span', { class: 'kr-meta' }, `#${task.id}　${rules.formatDateTime(at, now)}`)))
        : [h('p', { class: 'kr-hint' }, '期限が近い業務はありません。')])));
  }

  private _toggleNotices(open: boolean): void {
    this._notices.hidden = !open;
    this._bell.setAttribute('aria-expanded', String(open));
  }

  // ---- 一覧・担当者別 ----

  private _table(tasks: ITask[], now: number, head: boolean): HTMLElement {
    const table: HTMLElement = h('div', { class: head ? 'kr-card' : '' });
    if (head) {
      table.append(h('div', { class: 'kr-cols kr-list-head', 'aria-hidden': 'true' },
        ...['業務名', '担当者', '状態', '進捗率', '次の期限', ''].map(label => h('span', {}, label))));
    }
    for (const task of tasks) table.append(this._row(task, now));
    return table;
  }

  private _row(task: ITask, now: number): HTMLElement {
    return h('button', { class: 'kr-cols kr-row', type: 'button', 'data-focus': `task-${task.id}`, onclick: () => this._open(task) },
      h('span', {},
        h('span', { class: 'kr-meta' }, this._path(task)),
        h('span', { class: 'kr-title' }, task.title, task.hasAttachments
          && h('span', { role: 'img', 'aria-label': '添付あり' }, icon('clip')))),
      this._person(task.owner, '担当者未設定'), this._status(task), this._progress(task.progress), this._due(task, now), icon('right'));
  }

  private _path(task: ITask): string {
    return [[task.project, task.phase].filter(Boolean).join(' / '), `#${task.id}`].filter(Boolean).join('　');
  }

  private _person(person: IPerson | undefined, none: string): HTMLElement {
    return person ? h('span', { class: 'kr-person' },
      h('span', { class: 'kr-avatar', 'aria-hidden': 'true' }, Array.from(person.name)[0]), h('span', {}, person.name))
      : h('span', { class: 'kr-hint' }, none);
  }

  private _status(task: ITask): HTMLElement {
    return h('span', { class: 'kr-status', 'data-status': task.status }, task.status);
  }

  private _progress(value: number): HTMLElement {
    return h('span', { class: 'kr-progress' },
      h('span', { class: 'kr-track' }, h('span', { style: `width:${value}%` })), h('b', {}, `${value}%`));
  }

  private _due(task: ITask, now: number): HTMLElement {
    const due: rules.IDue | undefined = rules.nextDue(task);
    if (!due) return h('span', { class: 'kr-hint' }, '完了済み');
    const label: string = rules.DUE_LABELS[due.kind];
    if (due.at === undefined) return h('span', { class: 'kr-due' }, h('span', {}, label), '期限なし');
    const late: boolean = due.at <= now;
    const suffix: string = late ? '・超過' : rules.dayKey(due.at) === rules.dayKey(now) ? '・本日' : '';
    return h('span', { class: 'kr-due', 'data-late': late }, h('span', {}, label + suffix), rules.formatDateTime(due.at, now));
  }

  private _people(tasks: ITask[], now: number): HTMLElement {
    return h('div', { class: 'kr-people' }, ...rules.summarizeByOwner(tasks).map(group =>
      h('section', { class: 'kr-card' },
        h('div', { class: 'kr-group-head' },
          h('h2', {}, this._person(group.owner, '担当者未設定')),
          h('p', { class: 'kr-group-stats' },
            h('span', {}, '完了 ', h('b', {}, `${group.done} / ${group.tasks.length}件`)),
            h('span', {}, '平均進捗率 ', h('b', {}, `${group.average}%`)))),
        this._table(group.tasks, now, false))));
  }

  // ---- カレンダー ----

  private _calendar(tasks: ITask[], now: number): HTMLElement {
    const kind: rules.DueKind = this._calendarKind;
    const days: Map<string, ITask[]> = rules.groupByDay(tasks, kind);
    const today: string = rules.dayKey(now);
    const move = (month: rules.IMonth, day?: string): void => {
      this._month = month;
      this._day = day ?? `${month.year}-${String(month.month).padStart(2, '0')}-01`;
      this._renderContent();
    };
    const step = (amount: number, name: string, label: string): HTMLElement => h('button', {
      class: 'kr-button kr-square', type: 'button', 'aria-label': label, 'data-focus': `month-${name}`,
      onclick: () => move(rules.shiftMonth(this._month, amount))
    }, icon(name));
    const selected: ITask[] = days.get(this._day) ?? [];
    const [, month, day] = this._day.split('-').map(Number);

    return h('div', {},
      h('div', { class: 'kr-cal-head' },
        step(-1, 'left', '前の月'), h('h2', { 'aria-live': 'polite' }, `${this._month.year}年${this._month.month}月`), step(1, 'right', '次の月'),
        h('button', { class: 'kr-button', type: 'button', 'data-focus': 'month-today', onclick: () => move(rules.monthOf(this._now()), rules.dayKey(this._now())) }, '今日'),
        h('div', { class: 'kr-chips', role: 'group', 'aria-label': '表示する期限' }, ...(['submit', 'review'] as const).map(value => h('button', {
          class: 'kr-chip', type: 'button', 'aria-pressed': String(kind === value), 'data-focus': `due-${value}`,
          onclick: () => { this._calendarKind = value; this._renderContent(); }
        }, `${rules.DUE_LABELS[value]}期限`)))),
      h('div', { class: 'kr-cal' },
        h('div', { class: 'kr-card' },
          h('div', { class: 'kr-week', 'aria-hidden': 'true' }, ...Array.from('日月火水木金土').map(name => h('span', {}, name))),
          h('div', { class: 'kr-days' }, ...rules.calendarDays(this._month).map(cell => {
            const count: number = days.get(cell.key)?.length ?? 0;
            return h('button', {
              class: 'kr-day', type: 'button', 'aria-pressed': String(cell.key === this._day), 'data-focus': `day-${cell.key}`,
              'data-out': !cell.inMonth, 'data-today': cell.key === today,
              'aria-label': `${Number(cell.key.slice(5, 7))}月${cell.day}日　${count}件`,
              onclick: () => { this._day = cell.key; this._renderContent(); }
            }, h('span', { class: 'kr-date' }, String(cell.day)), count > 0 && h('span', { class: 'kr-count' }, `${count}件`));
          }))),
        h('section', { class: 'kr-card kr-agenda' },
          h('h3', {}, `${month}月${day}日の${rules.DUE_LABELS[kind]}期限　${selected.length}件`),
          ...(selected.length ? selected.map(task => h('button', {
            class: 'kr-agenda-item', type: 'button', 'data-focus': `task-${task.id}`, onclick: () => this._open(task)
          }, h('b', {}, rules.formatTime(rules.dueOf(task, kind)!)),
          h('span', {}, h('span', { class: 'kr-meta' }, this._path(task)), h('span', { class: 'kr-title' }, task.title)), this._status(task)))
            : [h('p', { class: 'kr-empty' }, 'この日が期限の業務はありません。')]))));
  }

  // ---- 詳細 ----

  /** previous は、開き直す前に保存できなかった入力。 */
  private _open(task: ITask, previous?: rules.ITaskInput): void {
    this._closeDetail();
    const now: number = this._now();
    const actions: rules.Action[] = rules.actionsFor(task, this._snapshot!.me.id);
    const editing: boolean = actions.includes('save');
    const progress: HTMLInputElement = h('input', {
      class: 'kr-field', type: 'text', inputmode: 'numeric', value: task.progress, autocomplete: 'off', 'aria-describedby': 'kr-progress-hint'
    }) as HTMLInputElement;
    const report: HTMLTextAreaElement = h('textarea', { class: 'kr-field' }) as HTMLTextAreaElement;
    report.value = task.report;
    const message: HTMLElement = h('div', { class: 'kr-banner', 'data-kind': 'error', role: 'alert', hidden: true });
    const date = (at: number | undefined): string => at === undefined ? '未設定' : rules.formatDateTime(at, now);
    const fact = (label: string, value: string | HTMLElement): HTMLElement => h('div', {}, h('dt', {}, label), h('dd', {}, value));
    const block = (label: string, value: string): HTMLElement =>
      h('section', {}, h('h3', { class: 'kr-label' }, label), h('p', { class: 'kr-text' }, value));
    const buttons: HTMLElement[] = actions.map(action => h('button', {
      class: `kr-button ${action === 'submit' || action === 'complete' ? 'kr-primary' : ''}`, type: 'button', 'data-action': action,
      onclick: () => { this._run(action).catch(error => this._showFailure(error)); }
    }, ACTION_LABELS[action]));

    const dialog: HTMLDialogElement = h('dialog', { class: 'kr-dialog', 'aria-labelledby': 'kr-detail-title' },
      h('div', { class: 'kr-dialog-head' },
        h('div', {}, h('p', { class: 'kr-meta' }, this._path(task)), h('h2', { id: 'kr-detail-title' }, task.title)),
        h('button', { class: 'kr-button kr-square', type: 'button', 'aria-label': '閉じる', onclick: () => this._requestClose() }, icon('close'))),
      h('div', { class: 'kr-dialog-body' },
        message,
        h('dl', { class: 'kr-facts' },
          fact('状態', this._status(task)), fact('進捗率', `${task.progress}%`), fact('種別', task.kind || '未設定'),
          fact('担当者', task.owner?.name ?? '未設定'), fact('提出期限', date(task.submitDue)), fact('添付', task.hasAttachments ? 'あり' : 'なし'),
          fact('確認者', task.reviewer?.name ?? '未設定'), fact('確認期限', date(task.reviewDue))),
        task.request && block('依頼内容', task.request),
        !editing && task.report && block('報告内容', task.report),
        previous && h('section', {}, h('h3', { class: 'kr-label' }, '開き直す前の入力（保存されていません）'),
          h('p', { class: 'kr-text' }, `進捗率　${previous.progress}\n${previous.report}`)),
        editing && h('div', { class: 'kr-form' },
          h('label', {}, h('span', { class: 'kr-label' }, '進捗率（%）'), progress),
          h('p', { class: 'kr-hint', id: 'kr-progress-hint' }, '0～100の整数。100％にしただけでは完了になりません。'),
          h('label', {}, h('span', { class: 'kr-label' }, '報告内容'), report),
          h('p', { class: 'kr-hint' }, '成果物を添付する場合は、先に「業務を編集」で添付し、開き直してから入力してください。報告には成果物のファイル名と変更点を書いてください。')),
        actions.includes('return') && h('p', { class: 'kr-hint' }, '差し戻す場合は、先に「添付・コメント」で理由を伝えてください。'),
        buttons.length > 0 && h('div', { class: 'kr-buttons' }, ...buttons),
        h('div', { class: 'kr-buttons' },
          this._formLink('edit', 'open', '業務を編集', '', undefined, task.id),
          this._formLink('view', 'clip', '添付・コメント', '', undefined, task.id)))) as HTMLDialogElement;
    dialog.addEventListener('cancel', event => { event.preventDefault(); this._requestClose(); });

    this._detail = { task, dialog, message, stale: false, ...(editing ? { progress, report } : {}) };
    this._root.append(dialog);
    dialog.showModal();
  }

  private _input(detail: IDetail): rules.ITaskInput {
    return {
      progress: detail.progress?.value ?? String(detail.task.progress),
      report: detail.report?.value ?? detail.task.report
    };
  }

  private _isDirty(detail: IDetail): boolean {
    const input: rules.ITaskInput = this._input(detail);
    return input.progress !== String(detail.task.progress) || input.report !== detail.task.report.replace(/\r\n?/g, '\n');
  }

  private _requestClose(): void {
    const detail: IDetail | undefined = this._detail;
    if (!detail || this._writing) return;
    if (!this._isDirty(detail)) return this._closeDetail();
    this._showMessage(detail, ['保存していない入力があります。'],
      h('button', { class: 'kr-button', type: 'button', onclick: () => this._closeDetail() }, '入力を破棄して閉じる'));
  }

  private _closeDetail(): void {
    const detail: IDetail | undefined = this._detail;
    if (!detail) return;
    this._detail = undefined;
    detail.dialog.close();
    detail.dialog.remove();
    // 一覧は描き直されていることがあるので、同じ業務の行を探して戻る。
    this._content.querySelector<HTMLElement>(`[data-focus="task-${detail.task.id}"]`)?.focus({ preventScroll: true });
  }

  private _showMessage(detail: IDetail, reasons: string[], action?: Child): void {
    detail.message.replaceChildren(
      ...(reasons.length > 1 ? [h('ul', {}, ...reasons.map(reason => h('li', {}, reason)))] : [h('p', {}, reasons[0])]),
      ...(action ? [action as Node] : []));
    detail.message.hidden = false;
    detail.message.scrollIntoView?.({ block: 'nearest' });
  }

  private _setBusy(detail: IDetail, busy: boolean): void {
    detail.dialog.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button => { button.disabled = busy; });
    // 入力は控えられるように、消さずに読み取り専用にする。
    for (const field of [detail.progress, detail.report]) if (field) field.readOnly = busy;
  }

  private _markStale(detail: IDetail, reason: string): void {
    detail.stale = true;
    this._setBusy(detail, true);
    this._showMessage(detail, [reason], h('button', {
      class: 'kr-button', type: 'button', onclick: () => { this._reopen(detail).catch(error => this._showFailure(error)); }
    }, '最新の内容で開き直す'));
  }

  private async _reopen(detail: IDetail): Promise<void> {
    const previous: rules.ITaskInput | undefined = this._isDirty(detail) ? this._input(detail) : undefined;
    this._closeDetail();
    await this._reload();
    const latest: ITask | undefined = this._snapshot?.tasks.find(task => task.id === detail.task.id);
    if (latest && !this._detail) this._open(latest, previous);
  }

  /** 取得した一覧と、開いている詳細を突き合わせる。 */
  private _syncDetail(): void {
    const detail: IDetail | undefined = this._detail;
    if (!detail) return;
    const latest: ITask | undefined = this._snapshot?.tasks.find(task => task.id === detail.task.id);
    if (!latest) {
      this._closeDetail();
      this._notify('開いていた業務は表示できる範囲から外れたため、詳細を閉じました');
    } else if (latest.etag !== detail.task.etag && !detail.stale) {
      this._markStale(detail, 'この業務は、開いた後に更新されました。必要な入力を控えてから、開き直してください。');
    }
  }

  private async _run(action: rules.Action): Promise<void> {
    const detail: IDetail | undefined = this._detail;
    if (!detail || this._writing || detail.stale || !this._snapshot) return;
    const result: rules.ChangeResult = rules.planChange(detail.task, action, this._input(detail), this._snapshot.me.id);
    if (!result.ok) return this._showMessage(detail, result.reasons);

    this._writing = true;
    this._generation++;
    this._setLoading(false);
    window.clearTimeout(this._timer);
    detail.message.hidden = true;
    this._setBusy(detail, true);
    try {
      await this._gateway.update(detail.task, result.change);
    } catch (error) {
      this._writing = false;
      if (this._disposed) return;
      const kind: string = error instanceof GatewayError ? error.kind : 'other';
      if (kind === 'conflict' || kind === 'network') {
        this._markStale(detail, messageOf(error));
      } else {
        this._setBusy(detail, false);
        this._showMessage(detail, [messageOf(error)]);
      }
      this._schedule(Math.max(REFRESH_MS, error instanceof GatewayError ? error.retryAfterMs : 0));
      return;
    }
    this._writing = false;
    if (this._disposed) return;
    this._closeDetail();
    this._notify(DONE_MESSAGES[action]);
    await this._load();
  }

  // ---- 見た目 ----

  private _savedTheme(): Theme {
    try {
      const saved: string | null = window.localStorage.getItem(THEME_KEY);
      return THEMES.find(([theme]) => theme === saved)?.[0] ?? 'standard';
    } catch {
      return 'standard';
    }
  }

  private _setTheme(theme: Theme, save: boolean = false): void {
    this._root.dataset.theme = theme;
    if (save) {
      try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* 保存できない環境では、この表示中だけ適用する。 */ }
    }
    const select: HTMLSelectElement = h('select', {
      class: 'kr-theme-select', 'aria-label': '見た目', 'data-focus': 'theme-select',
      onchange: () => this._setTheme(select.value as Theme, true)
    }, ...THEMES.map(([value, label]) => h('option', { value }, label))) as HTMLSelectElement;
    select.value = theme;
    this._keepFocus(this._themes, () => this._themes.replaceChildren(h('span', {}, '見た目'), ...THEMES.map(([value, label]) => h('button', {
      class: 'kr-theme', type: 'button', 'aria-pressed': String(theme === value), 'data-focus': `theme-${value}`,
      onclick: () => this._setTheme(value, true)
    }, label)), select));
  }
}
