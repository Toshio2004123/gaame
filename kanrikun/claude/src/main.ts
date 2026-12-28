import { KanrikunApp, type IDraft } from '../../teams/src/component/ui';
import { Forms, type IFormDraft } from './forms';
import type { IClaude } from './platform';
import { Store } from './store';

interface IState { detail?: IDraft; form?: IFormDraft }

function start(saved: unknown): void {
  const claude = (window as unknown as { claude: IClaude }).claude;
  const root = document.getElementById('app')!;
  const store = new Store(claude);
  const forms = new Forms(root, store);
  const app = new KanrikunApp(root, store, {
    siteTitle: '', siteUrl: '', canManageLists: false, openForm: (form, id) => forms.open(form, id)
  });
  app.start();
  // 新しい版で開き直されても、書きかけの入力を失わないようにする。
  claude?.hot?.snapshot?.(() => ({ detail: app.draft(), form: forms.draft() }));
  store.discover().then(async () => {
    store.watch(() => app.refresh());
    const { detail, form } = (saved ?? {}) as IState;
    if (detail) await app.restore(detail);
    if (form && await forms.open(form.form, form.id, form.values)) app.refresh();
  }).catch(() => undefined); // 接続できない理由は一覧の画面に表示される。
}

const hot = (window as unknown as { claude?: IClaude }).claude?.hot;
if (hot?.ready) hot.ready(start); else start(hot?.data);
