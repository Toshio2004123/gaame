import { KanrikunApp } from '../../teams/src/component/ui';
import { Forms } from './forms';
import { LocalClaude } from './local';
import { save } from './save';
import { Store } from './store';

const get = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const ME = 'kanrikun.me';

// http で置いた場合など、randomUUID がない環境で補う。
crypto.randomUUID ??= () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c =>
  (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)) as ReturnType<Crypto['randomUUID']>;

async function start(): Promise<void> {
  const notice = get('notice');
  const [join, tools, confirm] = [get<HTMLFormElement>('join'), get('tools'), get('confirm')];
  const [name, who, picker] = [get<HTMLInputElement>('name'), get<HTMLSelectElement>('who'), get<HTMLInputElement>('backup')];
  const local = await LocalClaude.open();
  let app: KanrikunApp | undefined;
  let pending = '';

  const remember = (id: string): void => {
    local.meId = id;
    try { localStorage.setItem(ME, id); } catch { /* 覚えられない環境では、次回は先頭の人で開く。 */ }
  };
  const show = async (): Promise<void> => {
    const people = await local.people();
    app?.dispose();
    app = undefined;
    join.hidden = people.length > 0;
    get('cancel').hidden = !people.length;
    tools.hidden = false;
    who.parentElement!.hidden = get('invite').hidden = get('export').hidden = !people.length;
    notice.textContent = people.length ? '' : 'はじめに、あなたの名前を登録してください。業務はこのブラウザの中だけに保存されます。';
    if (!people.length) return;
    if (!people.some(one => one.id === local.meId)) remember(people[0].id);
    who.replaceChildren(...people.map(one => new Option(one.name, one.id)));
    who.value = local.meId;
    const store = new Store(local, true);
    const forms = new Forms(get('app'), store);
    app = new KanrikunApp(get('app'), store, { siteTitle: '', siteUrl: '', canManageLists: false, openForm: (form, id) => forms.open(form, id) });
    app.start();
  };
  const run = (work: () => Promise<void>) => (event?: Event): void => {
    event?.preventDefault();
    work().catch(error => { notice.textContent = error instanceof Error ? error.message : '保存できませんでした。ブラウザの空き容量を確認してください。'; });
  };

  join.addEventListener('submit', run(async () => {
    const value = name.value.trim();
    if (!value) return;
    const first = !(await local.people()).length;
    const id = await local.addPerson(value);
    if (first) remember(id);
    name.value = '';
    navigator.storage?.persist?.().catch(() => undefined);
    await show();
  }));
  who.addEventListener('change', run(async () => { remember(who.value); await show(); }));
  get('invite').addEventListener('click', () => { join.hidden = false; name.focus(); });
  get('cancel').addEventListener('click', () => { join.hidden = true; });
  get('export').addEventListener('click', run(async () => {
    const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    save(await local.backup(), `かんりくん_${day}.json`);
  }));
  get('import').addEventListener('click', () => picker.click());
  picker.addEventListener('change', run(async () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file) return;
    pending = await file.text();
    if ((await local.people()).length) { confirm.hidden = false; return; }
    await local.restore(pending);
    await show();
  }));
  get('keep').addEventListener('click', () => { confirm.hidden = true; pending = ''; });
  get('replace').addEventListener('click', run(async () => {
    confirm.hidden = true;
    await local.restore(pending);
    pending = '';
    await show();
  }));

  try { local.meId = localStorage.getItem(ME) ?? ''; } catch { /* 上と同じ */ }
  await show();
}

start().catch(() => {
  get('notice').textContent = 'この開き方では保存できません。ファイルを端末に保存し、Chrome、Edge などのブラウザで、シークレットモードを使わずに開いてください。';
});
