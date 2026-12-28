import { KanrikunApp } from '../../teams/src/component/ui';
import { Forms } from './forms';
import { SharedClaude, type IFolder } from './shared';
import { Store } from './store';

const get = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const ME = 'kanrikun.me';
const picker = (window as unknown as { showDirectoryPicker?(options: object): Promise<IFolder> }).showDirectoryPicker;

/** 選んだフォルダを次回のために覚える。覚えられなくても、毎回選べば使える。 */
async function remembered(value?: IFolder): Promise<IFolder | undefined> {
  try {
    return await new Promise((resolve, reject) => {
      const opening = indexedDB.open('kanrikun-shared', 1);
      opening.onupgradeneeded = () => { opening.result.createObjectStore('folder'); };
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        try {
          const store = opening.result.transaction('folder', value ? 'readwrite' : 'readonly').objectStore('folder');
          const request = value ? store.put(value, 'last') : store.get('last');
          request.onerror = () => reject(request.error);
          request.onsuccess = () => resolve(value ?? request.result as IFolder | undefined);
        } catch (error) { reject(error); }
      };
    });
  } catch { return undefined; }
}

async function start(): Promise<void> {
  const [notice, connect, fresh, tools, join, list] = ['notice', 'connect', 'fresh', 'tools', 'join', 'conflicts'].map(id => get(id));
  const [name, who, reconnect] = [get<HTMLInputElement>('name'), get<HTMLSelectElement>('who'), get('reconnect')];
  let last = await remembered();
  let folder: IFolder | undefined;
  let shared: SharedClaude | undefined;
  let app: KanrikunApp | undefined;
  let opened: string | undefined;

  const run = (work: () => Promise<void>) => (event?: Event): void => {
    event?.preventDefault();
    notice.textContent = '';
    work().catch(error => {
      if ((error as DOMException).name === 'AbortError') return;
      notice.textContent = 'フォルダを読み書きできませんでした。フォルダが残っているか、編集を許可したか、OneDrive の同期が動いているかを確認してください。';
    });
  };
  const remember = (id: string): void => {
    shared!.meId = id;
    try { localStorage.setItem(ME, id); } catch { /* 覚えられない環境では、開くたびに選ぶ。 */ }
  };

  const showConnect = (): void => {
    shared?.release();
    shared = undefined;
    app?.dispose();
    app = undefined;
    opened = undefined;
    get('app').replaceChildren();
    list.replaceChildren();
    connect.hidden = false;
    tools.hidden = join.hidden = fresh.hidden = true;
    reconnect.hidden = !last;
    reconnect.textContent = `前回の「${last?.name}」につなぐ`;
    get('pick').textContent = last ? '別のフォルダを選ぶ' : '共有フォルダを選ぶ';
  };

  const showConflicts = (): void => {
    if (!shared) return;
    const current = shared;
    const names = new Map(current.people().map(one => [one.id, one.name]));
    list.replaceChildren(...current.conflicts().map(conflict => {
      const box = document.createElement('div');
      box.className = 'conflict';
      const text = document.createElement('p');
      text.textContent = `「${conflict.title}」（#${conflict.path.split('/')[1]}）が、ほぼ同時に保存されました。残す内容を選んでください。選ばなかった内容は一覧に出なくなります。`;
      box.append(text, ...[conflict.shown, ...conflict.others].map((version, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        const time = new Date(version.at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        const content = version.data ? `${version.data.title}／${version.data.status}／${version.data.progress}%` : '削除';
        button.textContent = `${names.get(version.by) ?? '不明な人'}　${time}　${content}${i ? '' : '（表示中）'}`;
        button.addEventListener('click', run(() => current.settle(conflict, version)));
        return button;
      }));
      return box;
    }));
    if (current.unreadable) {
      const text = document.createElement('p');
      text.textContent = `読み取れないファイルが${current.unreadable}件あります。同期中なら、しばらくすると表示されます。`;
      list.append(text);
    }
  };

  const showPeople = (): void => {
    if (!shared) return;
    const people = shared.people();
    const known = people.some(one => one.id === shared!.meId);
    who.replaceChildren(...(known ? [] : [new Option('選んでください', '')]), ...people.map(one => new Option(one.name, one.id)));
    who.value = known ? shared.meId : '';
    who.parentElement!.hidden = !people.length;
  };

  const show = (): void => {
    if (!shared) return;
    showPeople();
    showConflicts();
    if (opened !== undefined && opened === shared.meId) return;
    app?.dispose();
    app = undefined;
    shared.release();
    shared.onChange(() => { showPeople(); showConflicts(); app?.refresh(); });
    const known = shared.people().some(one => one.id === shared!.meId);
    get('invite').hidden = !known;
    join.hidden = known;
    get('cancel').hidden = true;
    opened = known ? shared.meId : undefined;
    if (!known) {
      get('app').replaceChildren();
      notice.textContent = shared.people().length ? '「あなた」から自分の名前を選んでください。ない場合は、下で登録してください。' : 'はじめに、あなたの名前を登録してください。';
      return;
    }
    const store = new Store(shared, true);
    const forms = new Forms(get('app'), store);
    app = new KanrikunApp(get('app'), store, { siteTitle: '', siteUrl: '', canManageLists: false, openForm: (form, id) => forms.open(form, id) });
    app.start();
  };

  const enter = async (create: boolean): Promise<void> => {
    const next = await SharedClaude.open(folder!, create);
    connect.hidden = true;
    fresh.hidden = !!next;
    if (!next) { get('fresh-name').textContent = folder!.name; return; }
    notice.textContent = '業務を読み込んでいます。';
    try { await next.scan(); } catch (error) { showConnect(); throw error; }
    notice.textContent = '';
    shared = next;
    last = folder;
    await remembered(folder);
    try { shared.meId = localStorage.getItem(ME) ?? ''; } catch { /* 上と同じ */ }
    get('place').textContent = `保存先: ${folder!.name}`;
    tools.hidden = false;
    show();
  };
  const choose = async (): Promise<void> => {
    folder = await picker!.call(window, { id: 'kanrikun', mode: 'readwrite' });
    showConnect();
    await enter(false);
  };

  get('pick').addEventListener('click', run(choose));
  get('other').addEventListener('click', run(choose));
  get('change').addEventListener('click', () => { notice.textContent = ''; showConnect(); });
  get('begin').addEventListener('click', run(() => enter(true)));
  reconnect.addEventListener('click', run(async () => {
    folder = last!;
    if (await folder.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error();
    await enter(false);
  }));
  who.addEventListener('change', run(async () => { if (who.value) remember(who.value); show(); }));
  get('invite').addEventListener('click', () => { join.hidden = get('cancel').hidden = false; name.focus(); });
  get('cancel').addEventListener('click', () => { join.hidden = true; });
  join.addEventListener('submit', run(async () => {
    const value = name.value.trim();
    if (!value || !shared) return;
    const existing = shared.people().find(one => one.name === value);
    if (existing && opened) { notice.textContent = '同じ名前の人がいます。区別できる名前にしてください。'; return; }
    const id = existing?.id ?? await shared.addPerson(value);
    if (!opened) remember(id);
    name.value = '';
    join.hidden = true;
    show();
  }));

  notice.textContent = '';
  if (!picker) {
    notice.textContent = 'このブラウザでは共有フォルダにつなげません。PCの Microsoft Edge か Google Chrome で開いてください。';
    return;
  }
  showConnect();
  if (last && await last.queryPermission({ mode: 'readwrite' }) === 'granted') { folder = last; run(() => enter(false))(); }
}

start().catch(() => {
  get('notice').textContent = '開けませんでした。ファイルをPCに保存し、Microsoft Edge か Google Chrome で開き直してください。';
});
