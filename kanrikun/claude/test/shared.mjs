// 配布用HTMLをファイルのまま2つのブラウザで開く。それぞれ別のフォルダを使い、その間を写して OneDrive の同期に見立てる。
// 本物のフォルダと許可の画面を使うため、画面のある環境（xvfb-run など）と xdotool が必要。日本語のフォルダ名を使うため、文字コードは UTF-8 にする。
//   node build.mjs && LANG=C.UTF-8 xvfb-run -a -s "-screen 0 1280x900x24" node test/shared.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright')
const url = new URL('../dist/かんりくん.html', import.meta.url).href
const work = mkdtempSync(join(tmpdir(), 'kanrikun-'))
const folders = ['a', 'b'].map(name => join(work, name, 'チャネル'))
folders.forEach(folder => mkdirSync(folder, { recursive: true }))
const records = folder => join(folder, 'かんりくんデータ', '記録')
const requests = []
const sleep = ms => new Promise(done => setTimeout(done, ms))
const shot = (page, name) => process.env.SCREENSHOT_DIR && page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/shared-${name}.png` })
const sync = () => { for (const [from, to] of [folders, [...folders].reverse()]) cpSync(from, to, { recursive: true, force: false }) }

async function open(folder) {
  process.chdir(folder)
  const browser = await chromium.launch({ headless: false })
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage()
  page.setDefaultTimeout(15000)
  page.errors = []
  page.folder = folder
  page.on('pageerror', e => page.errors.push(e.message))
  page.on('request', r => { if (!/^(file|blob|data):/.test(r.url())) requests.push(r.url()) })
  await page.goto(url)
  return page
}
const press = async (x, y) => { await sleep(1200); execFileSync('xdotool', ['mousemove', String(x), String(y), 'click', '1']) }
const allow = () => press(795, 202)
/** 起動した場所のフォルダが選択画面の左側に出るので、それを選ぶ。位置は Linux の画面に合わせている。 */
async function connect(page) {
  await button(page, '共有フォルダを選ぶ').click()
  await sleep(1500)
  await press(56, 173)
  await press(1074, 798)
  await allow()
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const row = (page, title) => page.locator('#kr-content .kr-row').filter({ hasText: title })
const top = page => page.locator('dialog').last()
const has = (locator, text) => locator.filter({ hasText: text }).first().waitFor()
const closed = page => page.locator('dialog').first().waitFor({ state: 'detached' })
const refresh = page => button(page, '更新').click()
async function join_(page, name) { await page.locator('#name').fill(name); await button(page, '登録').click(); await has(page.locator('#kr-content'), '業務') }
async function add(page, title, more = async () => {}) {
  await button(page, '業務を追加').click()
  await page.getByLabel('業務名（必須）').fill(title)
  await more(page)
  await button(page, '登録する').click()
  await closed(page)
}
async function progress(page, title, value) {
  await row(page, title).click()
  await page.getByLabel('進捗率').fill(String(value))
  await page.locator('[data-action=save]').click()
  await closed(page)
}

try {
  const a = await open(folders[0])
  await has(a.locator('#connect'), '共有フォルダにつなぐ')
  await shot(a, 'connect')
  await connect(a)
  await has(a.locator('#fresh'), 'チャネル')
  assert(!existsSync(records(folders[0])))
  await button(a, 'ここで始める').click()
  await join_(a, '試験 太郎')
  await has(a.locator('#kr-content'), 'まだ業務がありません')
  sync()
  const b = await open(folders[1])
  await connect(b)
  await has(b.locator('#notice'), '自分の名前')
  await join_(b, '試験 花子')
  sync()
  console.log('合格　フォルダを選び、空の状態から2人が参加する')

  await a.locator('#who option', { hasText: '試験 花子' }).waitFor({ state: 'attached' })
  await add(a, '共有の業務', async page => {
    await page.locator('[name=owner]').selectOption({ label: '試験 太郎' })
    await page.locator('[name=reviewer]').selectOption({ label: '試験 花子' })
    await page.locator('[name=reviewDue]').fill('2027-01-16T17:00')
    await top(page).locator('input[type=file]').setInputFiles({ name: '表.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('中身') })
  })
  await row(a, '共有の業務').click()
  await a.locator('[data-action=submit]').click()
  await closed(a)
  sync()
  await has(row(b, '共有の業務'), '確認待ち') // 更新を押さなくても届く
  await row(b, '共有の業務').click()
  await button(b, '添付・コメント').click()
  const file = b.waitForEvent('download')
  await b.getByRole('link', { name: '表.xlsx' }).click()
  assert.equal(readFileSync(await (await file).path(), 'utf8'), '中身')
  await b.getByLabel('コメントを書く').fill('確認しました')
  await button(b, 'コメントする').click()
  await has(top(b), '試験 花子')
  await top(b).getByLabel('閉じる').click()
  await b.locator('[data-action=complete]').click()
  await closed(b)
  sync()
  await has(row(a, '共有の業務'), '完了')
  console.log('合格　登録、添付、提出、コメント、完了が相手の画面に届く')

  await add(a, '競合の業務', page => page.locator('[name=owner]').selectOption({ label: '試験 太郎' }))
  sync()
  await has(row(b, '競合の業務'), '0%')
  await b.locator('#who').selectOption({ label: '試験 太郎' })
  await has(b.locator('#kr-content'), '競合の業務')
  await progress(a, '競合の業務', 30)
  await progress(b, '競合の業務', 60)
  sync()
  for (const page of [a, b]) { await has(page.locator('.conflict'), '30%'); await has(page.locator('.conflict'), '60%') }
  await has(row(a, '競合の業務'), '60%')
  await shot(a, 'conflict')
  await a.locator('.conflict button', { hasText: '30%' }).click()
  await has(row(a, '競合の業務'), '30%')
  sync()
  await has(row(b, '競合の業務'), '30%')
  for (const page of [a, b]) assert.equal(await page.locator('.conflict').count(), 0)
  console.log('合格　同期前に2人が保存しても消えず、選んだ内容にそろう')

  await add(a, '同時A'); await add(b, '同時B')
  const task = readdirSync(records(folders[0])).find(name => name.startsWith('task-'))
  cpSync(join(records(folders[0]), task), join(records(folders[0]), task.replace('.json', '-DESKTOP-1.json')))
  writeFileSync(join(records(folders[0]), 'task-途中.json'), '{"id":')
  writeFileSync(join(records(folders[0]), 'task-偽.json'), JSON.stringify({ id: 'x', path: 'tasks/5', data: { title: 1 }, replaces: [], at: 1, by: '' }))
  sync()
  for (const page of [a, b]) { await has(page.locator('#kr-content'), '同時A'); await has(page.locator('#kr-content'), '同時B') }
  await has(a.locator('#conflicts'), '読み取れないファイルが2件')
  assert.equal(await a.locator('.conflict').count(), 0)
  assert.equal(await a.locator('#kr-content .kr-row').filter({ hasText: '業務' }).count(), 2)
  console.log('合格　同時の登録が両方残り、複製や書きかけのファイルでも壊れない')

  await b.reload()
  await has(b.locator('#kr-content'), '共有の業務') // 許可が残っている間は自動でつながる
  await button(b, 'フォルダを変える').click()
  await button(b, '前回の「チャネル」につなぐ').click()
  await has(b.locator('#kr-content'), '共有の業務')
  assert.equal(await b.locator('#who option:checked').innerText(), '試験 太郎')
  await shot(b, 'list')
  await row(b, '同時B').click()
  await button(b, '業務を編集').click()
  await button(b, '業務を削除').click()
  await button(b, '削除する').click()
  await row(b, '同時B').waitFor({ state: 'detached' })
  sync()
  await row(a, '同時B').waitFor({ state: 'detached' })
  console.log('合格　開き直すと前回のフォルダと名前で続けられ、削除も届く')

  rmSync(folders[1], { recursive: true })
  await refresh(b)
  await has(b.locator('#app'), '接続できません')
  assert.deepEqual([...a.errors, ...b.errors, ...requests], [])
  console.log('合格　フォルダがなくなると知らせ、外部とは通信しない')
} finally {
  process.chdir('/')
  rmSync(work, { recursive: true, force: true })
}
process.exit(0)
