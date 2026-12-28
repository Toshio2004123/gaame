// 別々の端末に当たる2つのブラウザから、同じ模擬データベースを使って操作する。Claude には接続しない。
// Playwright が必要。  node build.mjs && node test/browser.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright')
const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
const shots = process.env.SCREENSHOT_DIR
const NAMES = { u_a: '試験 太郎', u_b: '試験 花子', u_c: '試験 次郎' }
const browser = await chromium.launch()
const tests = []
const test = (name, run) => tests.push([name, run])

/** 実物と同じく、取引機能はなく占有（acquire）だけがあるデータベース。 */
class Backend {
  docs = new Map(); leases = new Map(); files = new Map(); version = 0; fail = undefined; log = []
  async call(op, path, arg) {
    this.log.push([op, path])
    const code = this.fail?.(op, path)
    if (code) return { error: code }
    if (op === 'set') { this.docs.set(path, arg); this.version++ }
    if (op === 'delete') { this.docs.delete(path); this.version++ }
    if (op === 'acquire') {
      const lease = this.leases.get(path)
      if (lease && lease.until > Date.now() && lease.holder !== arg.holder) return { value: { acquired: false } }
      this.leases.set(path, { holder: arg.holder, until: Date.now() + arg.ttlMs })
      return { value: { acquired: true } }
    }
    if (op === 'get') return { value: this.docs.get(path) ?? null }
    if (op === 'list') {
      const depth = path.split('/').length + 1
      const rows = [...this.docs].filter(([key]) => key.startsWith(path + '/') && key.split('/').length === depth)
        .map(([key, data]) => ({ id: key.split('/').pop(), data }))
      if (arg.order) rows.sort((a, b) => (a.data[arg.order] - b.data[arg.order]) * (arg.dir === 'desc' ? -1 : 1))
      return { value: rows.slice(0, arg.limit ?? 1000) }
    }
    if (op === 'upload') { const id = `file${this.files.size + 1}`; this.files.set(id, arg); return { value: id } }
    if (op === 'discard') this.files.delete(path)
    if (op === 'version') return { value: this.version }
    return { value: null }
  }
}

function fakeClaude({ me, names, write, hot }) {
  const call = async (op, path, arg) => {
    const { value, error } = await window.__backend(op, path, arg)
    if (error) throw { code: error, message: 'test' }
    return value
  }
  const snap = (id, data) => ({ id, exists: !!data, data: () => data ?? undefined })
  const check = (path, parity) => { if (path.split('/').length % 2 !== parity || !/^[\w\-.~:@+/]+$/.test(path)) throw new TypeError(path) }
  const query = (path, options = {}) => ({
    orderBy: (order, dir) => query(path, { ...options, order, dir }),
    limit: limit => query(path, { ...options, limit }),
    get: async () => ({ docs: (await call('list', path, options)).map(r => snap(r.id, r.data)), metadata: { fromCache: false, hasPendingWrites: false } }),
    onSnapshot(next, failed) {
      let last = -1
      const timer = setInterval(async () => {
        try {
          const version = await call('version', '')
          if (version !== last) { last = version; next(await this.get()) }
        } catch (e) { clearInterval(timer); failed(e) }
      }, 100)
      return () => clearInterval(timer)
    }
  })
  const db = {
    collection: path => { check(path, 1); return query(path) },
    doc: path => {
      check(path, 0)
      return {
        get: async () => snap(path.split('/').pop(), await call('get', path)),
        set: data => call('set', path, JSON.parse(JSON.stringify(data))),
        delete: () => call('delete', path),
        acquire: options => call('acquire', path, options)
      }
    }
  }
  const profile = id => ({ id, name: names[id] ?? '' })
  const user = {
    me: async () => ({ id: me, name: names[me] ?? '' }), can: async () => write,
    profiles: async ids => Object.fromEntries(ids.map(id => [id, profile(id)])),
    search: async q => Object.keys(names).filter(id => names[id].includes(q)).map(profile)
  }
  const assets = {
    upload: async (blob, options) => {
      const type = options.type ?? blob.type
      if (!/^(image|video|text)\/|pdf|json/.test(type)) throw { code: 'unsupported_type', message: '' }
      return { id: await call('upload', '', { name: blob.name, type }) }
    },
    delete: id => call('discard', id)
  }
  window.claude = { use: async name => ({ db, user, assets })[name] ?? null, hot: { data: hot, snapshot: read => { window.__snapshot = read } } }
}

async function open(backend, me, { viewport = { width: 390, height: 844 }, write = true, hot } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, timezoneId: 'America/New_York' })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.errors = []
  page.on('pageerror', error => page.errors.push(error.message))
  await page.exposeFunction('__backend', (...args) => backend.call(...args))
  await page.addInitScript(fakeClaude, { me, names: NAMES, write, hot })
  await page.route('https://kanri.test/', route => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('https://kanri.test/')
  return page
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const row = (page, id) => page.locator(`#kr-content [data-focus="task-${id}"]`)
const top = page => page.locator('dialog').last()
const has = (locator, text) => locator.filter({ hasText: text }).first().waitFor()
const closed = page => page.locator('dialog').first().waitFor({ state: 'detached' })
async function add(page, title, fields = {}) {
  await button(page, '業務を追加').click()
  await top(page).getByLabel('業務名（必須）').fill(title)
  if (fields.owner) await top(page).locator('[name=owner]').selectOption(fields.owner)
  if (fields.reviewer) await top(page).locator('[name=reviewer]').selectOption(fields.reviewer)
  if (fields.submitDue) await top(page).locator('[name=submitDue]').fill(fields.submitDue)
  if (fields.reviewDue) await top(page).locator('[name=reviewDue]').fill(fields.reviewDue)
  if (fields.files) await top(page).locator('input[type=file]').setInputFiles(fields.files)
  await button(page, '登録する').click()
  await closed(page)
}

test('最初は空で、業務のデータを自動では作らない', async () => {
  const backend = new Backend()
  const page = await open(backend, 'u_a')
  await has(page.locator('#kr-content'), 'まだ業務がありません')
  assert.deepEqual([...backend.docs.keys()], ['members/u_a'])
  if (shots) await page.screenshot({ path: `${shots}/live-empty.png` })
})

test('登録から提出、差戻し、再提出、完了までを2台で行い、開き直しても残る', async () => {
  const backend = new Backend()
  const b = await open(backend, 'u_b')
  await has(b.locator('#kr-content'), 'まだ業務')
  const a = await open(backend, 'u_a')
  await add(a, '初回の業務', { owner: 'u_a', reviewer: 'u_b', submitDue: '2027-01-14T17:00', reviewDue: '2027-01-16T17:00', files: { name: '資料.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') } })
  assert.equal(backend.docs.get('tasks/1').submitDue, Date.parse('2027-01-14T17:00:00+09:00'))
  await has(row(b, 1), '01/14 17:00')
  const act = async (page, action) => { await row(page, 1).click(); await page.locator(`[data-action=${action}]`).click(); await closed(page) }
  await row(a, 1).click()
  await a.getByLabel('進捗率').fill('100')
  await a.getByLabel('報告内容').fill('資料.pdf を更新')
  await a.locator('[data-action=submit]').click()
  await closed(a)
  await has(row(b, 1), '確認待ち')
  await row(b, 1).click()
  await button(b, '添付・コメント').click()
  await has(top(b), '資料.pdf')
  await b.getByLabel('コメントを書く').fill('数字を直してください')
  await button(b, 'コメントする').click()
  await has(top(b), '試験 花子')
  if (shots) await b.screenshot({ path: `${shots}/live-comment.png` })
  await top(b).getByLabel('閉じる').click()
  await b.locator('[data-action=return]').click()
  await closed(b)
  await has(row(a, 1), '99%')
  await act(a, 'submit')
  await has(row(b, 1), '確認待ち')
  await act(b, 'complete')
  await has(row(a, 1), '完了')
  await a.reload()
  await has(row(a, 1), '100%')
  assert.deepEqual([...a.errors, ...b.errors], [])
})

test('同時に登録しても、業務IDが重ならない', async () => {
  const backend = new Backend()
  const pages = await Promise.all(['u_a', 'u_b', 'u_c'].map(me => open(backend, me)))
  await Promise.all(pages.map((page, i) => add(page, `同時${i}`)))
  assert.deepEqual([...backend.docs.keys()].filter(key => /^tasks\/\d+$/.test(key)).sort(), ['tasks/1', 'tasks/2', 'tasks/3'])
})

test('古い版での編集を拒否し、先の保存と入力の両方を残す', async () => {
  const backend = new Backend()
  const a = await open(backend, 'u_a')
  await add(a, '競合の確認', { owner: 'u_a' })
  const b = await open(backend, 'u_b')
  for (const page of [a, b]) { await row(page, 1).click(); await button(page, '業務を編集').click(); await top(page).getByLabel('業務名（必須）').waitFor() }
  await a.getByLabel('業務名（必須）').fill('先の保存')
  await button(a, '保存する').click()
  await has(a.locator('#kr-detail-title'), '先の保存')
  await b.getByLabel('業務名（必須）').fill('後の保存')
  await button(b, '保存する').click()
  await has(top(b).getByRole('alert'), '先に更新')
  assert.equal(backend.docs.get('tasks/1').title, '先の保存')
  assert.equal(await b.getByLabel('業務名（必須）').inputValue(), '後の保存')
})

test('不足した入力と使えない添付は、理由を示して登録しない', async () => {
  const backend = new Backend()
  const page = await open(backend, 'u_a')
  await button(page, '業務を追加').click()
  await button(page, '登録する').click()
  await has(top(page).getByRole('alert'), '業務名を入力')
  await page.getByLabel('業務名（必須）').fill('添付の確認')
  await top(page).locator('input[type=file]').setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') }, { name: '表.xlsx', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') }])
  await button(page, '登録する').click()
  await has(top(page).getByRole('alert'), '表.xlsx')
  assert.equal(backend.files.size, 0)
  assert(!backend.docs.has('tasks/1'))
  await page.getByLabel('表.xlsxを外す').click()
  await button(page, '登録する').click()
  await closed(page)
  assert.equal(backend.docs.get('tasks/1').files.length, 1)
})

test('候補にいない人を検索して担当者にでき、削除は確認してから行う', async () => {
  const backend = new Backend()
  const page = await open(backend, 'u_a')
  await button(page, '業務を追加').click()
  await page.getByLabel('業務名（必須）').fill('検索の確認')
  await page.getByLabel('候補にいない人を探す').fill('次郎')
  await button(page, '試験 次郎').click()
  await top(page).locator('[name=owner]').selectOption('u_c')
  await top(page).getByRole('checkbox', { name: '試験 次郎' }).check()
  await button(page, '登録する').click()
  await has(row(page, 1), '試験 次郎')
  assert.deepEqual(backend.docs.get('tasks/1').cc, ['u_c'])
  await row(page, 1).click()
  await button(page, '業務を編集').click()
  await button(page, '業務を削除').click()
  assert(backend.docs.has('tasks/1'))
  await button(page, '削除する').click()
  await has(page.locator('#kr-content'), 'まだ業務がありません')
  assert(!backend.docs.has('tasks/1'))
})

test('権限がない人には理由を示し、データを出さない', async () => {
  const backend = new Backend()
  await add(await open(backend, 'u_a'), '見えない業務')
  const page = await open(backend, 'u_b', { write: false })
  await has(page.locator('#kr-content'), '使う権限がありません')
  assert(!(await page.locator('#app').innerText()).includes('見えない業務'))
})

test('保存の通信が切れたら、保存できたか不明と伝える', async () => {
  const backend = new Backend()
  const page = await open(backend, 'u_a')
  await add(page, '通信の確認', { owner: 'u_a' })
  await row(page, 1).click()
  backend.fail = (op, path) => op === 'set' && path === 'tasks/1' ? 'unavailable' : undefined
  await page.locator('[data-action=save]').click()
  await has(top(page).getByRole('alert'), '保存できたか確認できません')
})

test('ページが新しい版に変わっても、書きかけの入力が戻る', async () => {
  const backend = new Backend()
  const page = await open(backend, 'u_a')
  await button(page, '業務を追加').click()
  await page.getByLabel('業務名（必須）').fill('書きかけ')
  const hot = await page.evaluate(() => window.__snapshot())
  const next = await open(backend, 'u_a', { hot })
  await next.getByLabel('業務名（必須）').waitFor()
  assert.equal(await next.getByLabel('業務名（必須）').inputValue(), '書きかけ')
})

test('入力画面が狭い幅でもはみ出さない', async () => {
  for (const width of [320, 390, 1280]) {
    const page = await open(new Backend(), 'u_a', { viewport: { width, height: 844 } })
    await button(page, '業務を追加').click()
    await page.getByLabel('業務名（必須）').waitFor()
    const [scroll, client] = await top(page).evaluate(d => [d.scrollWidth, d.clientWidth])
    assert(scroll <= client, `${width}: ${scroll} > ${client}`)
    if (shots) await page.screenshot({ path: `${shots}/live-form-${width}.png` })
    assert.deepEqual(page.errors, [])
  }
})

const results = await Promise.allSettled(tests.map(([, run]) => run()))
let failed = 0
results.forEach((result, i) => {
  const passed = result.status === 'fulfilled'
  if (!passed) failed++
  console.log(`${passed ? '合格' : '不合格'}　${tests[i][0]}`)
  if (!passed) console.log(String(result.reason?.stack ?? result.reason).slice(0, 700))
})
await browser.close()
console.log(`${tests.length - failed} / ${tests.length} 件合格`)
process.exit(failed ? 1 : 0)
