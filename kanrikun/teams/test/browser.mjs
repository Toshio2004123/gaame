// 実際のブラウザで専用画面を操作する。模擬 SharePoint を使い、会社の環境には接続しない。
// Playwright が必要。別途用意して  npm run test:browser  で実行する。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { startPreview } from '../scripts/preview.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const shots = process.env.SCREENSHOT_DIR
const preview = await startPreview()
const browser = await chromium.launch()
const tests = []
const test = (name, run) => tests.push([name, run])

/** 同じ模擬サイトを開いた2人（a: 担当者の山本、b: 確認者の小林）を1ページに並べる。 */
async function open({ users = { a: 1, b: 2 }, seed = true, admin = true, viewport = { width: 1280, height: 900 }, query = '?bare' } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'ja-JP' })
  const page = await context.newPage()
  page.errors = []
  page.on('pageerror', error => page.errors.push(error.message))
  await page.clock.install()
  await page.goto(preview.url + query)
  if (query === '?bare') {
    await page.evaluate(({ users, seed, admin }) => {
      if (seed) kanri.seed()
      kanri.apps = Object.entries(users).map(([id, user]) => {
        const element = document.createElement('div')
        element.id = id
        document.getElementById('app').append(element)
        return kanri.mount(element, user, admin)
      })
    }, { users, seed, admin })
  }
  return page
}
const row = (page, who, id) => page.locator(`#${who} #kr-content [data-focus="task-${id}"]`)
const dialog = (page, who) => page.locator(`#${who} dialog`)
const action = (page, who, name) => dialog(page, who).locator(`[data-action=${name}]`).click()
const shown = locator => locator.waitFor({ state: 'visible', timeout: 5000 })
const has = async (locator, text) => {
  await shown(locator)
  for (let i = 0; i < 50; i++) {
    if ((await locator.innerText()).includes(text)) return
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  assert.fail(`「${text}」が見つかりません: ${await locator.innerText()}`)
}
const poll = page => page.clock.runFor(20500)

test('T01 準備画面は確認してから作成し、権限のない人には作成させない', async () => {
  const page = await open({ users: { a: 1 }, seed: false })
  const create = page.getByRole('button', { name: '空のリストを作成' })
  await shown(create)
  assert(await create.isDisabled())
  assert.equal(await page.evaluate(() => kanri.fake.requests.filter(r => r.method === 'POST').length), 0)
  await page.getByRole('checkbox').check()
  await create.click()
  await has(page.locator('#a #kr-content'), 'まだ業務がありません')
  const other = await open({ users: { a: 1 }, seed: false, admin: false })
  await has(other.locator('#a #kr-content'), 'サイト所有者に確認')
  assert.equal(await other.getByRole('button', { name: '空のリストを作成' }).count(), 0)
})

test('T03 Aさんの進捗が、次の自動更新でBさんに表示される', async () => {
  const page = await open()
  await row(page, 'a', 3).click()
  await dialog(page, 'a').getByLabel('進捗率').fill('80')
  await action(page, 'a', 'save')
  await has(row(page, 'a', 3), '80%')
  assert.match(await row(page, 'b', 3).innerText(), /60%/)
  await poll(page)
  await has(row(page, 'b', 3), '80%')
})

test('T04 不正な進捗と提出条件の不足は、理由を示して保存しない', async () => {
  const page = await open()
  await page.evaluate(() => kanri.fake.edit(5, { reviewer: undefined, reviewDue: undefined }))
  await poll(page)
  await row(page, 'a', 5).click()
  await dialog(page, 'a').getByLabel('報告内容').fill('  ')
  for (const value of ['-1', '1.5', '101']) {
    await dialog(page, 'a').getByLabel('進捗率').fill(value)
    await action(page, 'a', 'save')
    await has(dialog(page, 'a').getByRole('alert'), '0～100の整数')
  }
  await dialog(page, 'a').getByLabel('進捗率').fill('100')
  await action(page, 'a', 'submit')
  for (const reason of ['確認者', '確認期限', '報告内容']) await has(dialog(page, 'a').getByRole('alert'), reason)
  assert.equal(await page.evaluate(() => kanri.fake.items[4].version), 2)
  await action(page, 'a', 'save')
  await has(row(page, 'a', 5), '進行中')
  await has(row(page, 'a', 5), '100%')
})

test('T05・T06 提出、差戻し、再提出、完了', async () => {
  const page = await open()
  const submit = async report => {
    await row(page, 'a', 3).click()
    await dialog(page, 'a').getByLabel('進捗率').fill('100')
    await dialog(page, 'a').getByLabel('報告内容').fill(report)
    await action(page, 'a', 'submit')
    await has(row(page, 'a', 3), '確認待ち')
    await poll(page)
    await has(row(page, 'b', 3), '確認待ち')
  }
  await submit('集計表を更新')
  await row(page, 'a', 3).click()
  assert.equal(await dialog(page, 'a').locator('[data-action]').count(), 0)
  await dialog(page, 'a').getByLabel('閉じる').click()
  await row(page, 'b', 3).click()
  await has(dialog(page, 'b'), '集計表を更新')
  await action(page, 'b', 'return')
  await has(row(page, 'b', 3), '99%')
  await poll(page)
  await has(row(page, 'a', 3), '差戻し')
  await submit('数量を修正')
  await row(page, 'b', 3).click()
  await action(page, 'b', 'complete')
  await has(row(page, 'b', 3), '100%')
  await poll(page)
  await has(row(page, 'a', 3), '完了')
  await page.locator('#a .kr-bell').click()
  assert(!(await page.locator('#a .kr-notices').innerText()).includes('備品リスト'))
  await page.keyboard.press('Escape')
  await row(page, 'b', 3).click()
  assert.equal(await dialog(page, 'b').locator('[data-action]').count(), 0)
})

test('T07 検索とカレンダーで件数・時刻・対象が一致する', async () => {
  const page = await open({ users: { a: 1 } })
  await shown(row(page, 'a', 1))
  await page.getByRole('searchbox').fill('棚卸し')
  assert.equal(await page.locator('#a .kr-row').count(), 2)
  await page.getByRole('tab', { name: 'カレンダー' }).click()
  assert.equal(await page.locator('#a .kr-count').count(), 2)
  await page.getByRole('button', { name: '1月14日' }).click()
  await has(page.locator('#a .kr-agenda'), '17:00')
  await has(page.locator('#a .kr-agenda'), '備品リストを更新')
  await page.getByRole('button', { name: '確認期限', exact: true }).click()
  await page.getByRole('button', { name: '次の月' }).click()
  await page.getByRole('button', { name: '2月2日' }).click()
  await has(page.locator('#a .kr-agenda'), '月次の在庫集計を提出')
  await row(page, 'a', 6).click()
  await has(dialog(page, 'a'), '02/02 17:00')
})

test('T08 通知は対応する本人だけに、絞り込みと関係なく出す', async () => {
  const page = await open({ users: { a: 1, c: 4 } })
  await shown(row(page, 'a', 1))
  assert.equal(await page.locator('#a .kr-bell').getAttribute('data-count'), '3')
  assert.equal(await page.locator('#c .kr-bell').getAttribute('data-count'), null)
  await page.locator('#a').getByRole('searchbox').fill('該当なし')
  assert.equal(await page.locator('#a .kr-bell').getAttribute('data-count'), '3')
  await page.locator('#a .kr-bell').click()
  for (const text of ['期限超過', '6時間以内', '3日以内']) await has(page.locator('#a .kr-notices'), text)
})

test('T10 別の更新を検出したら保存を止め、入力を控えて開き直せる', async () => {
  const page = await open()
  await row(page, 'a', 3).click()
  await dialog(page, 'a').getByLabel('報告内容').fill('Aの入力')
  await page.evaluate(() => kanri.fake.edit(3, { progress: 70 }))
  await action(page, 'a', 'save')
  await has(dialog(page, 'a').getByRole('alert'), '先に更新')
  assert.equal(await page.evaluate(() => kanri.fake.items[2].values.KrProgress), 70)
  assert.equal(await dialog(page, 'a').getByLabel('報告内容').inputValue(), 'Aの入力')
  await page.getByRole('button', { name: '最新の内容で開き直す' }).click()
  await has(dialog(page, 'a'), '開き直す前の入力')
  assert.equal(await dialog(page, 'a').getByLabel('進捗率').inputValue(), '70')
  await page.evaluate(() => kanri.fake.edit(3, { progress: 75 }))
  await poll(page)
  await has(dialog(page, 'a').getByRole('alert'), '開いた後に更新')
  assert(await dialog(page, 'a').locator('[data-action=save]').isDisabled())
})

test('T10 取得に失敗したら古い表示を消し、復旧後に表示し直す', async () => {
  const page = await open({ users: { a: 1 } })
  await row(page, 'a', 3).click()
  await page.evaluate(() => { kanri.fake.fail = () => 403 })
  await poll(page)
  await has(page.locator('#a #kr-content'), '権限がありません')
  assert.equal(await page.locator('#a dialog').count(), 0)
  assert(!(await page.locator('#a').innerText()).includes('備品リスト'))
  assert(await page.locator('#a .kr-bell').isDisabled())
  await page.evaluate(() => { kanri.fake.fail = undefined })
  await page.getByRole('button', { name: '再読み込み' }).click()
  await shown(row(page, 'a', 3))
})

test('保存中は二重送信せず、保存前に始めた取得の結果を使わない', async () => {
  const page = await open({ users: { a: 1 } })
  await row(page, 'a', 3).click()
  await page.evaluate(() => {
    const waits = []
    kanri.release = () => waits.splice(0).forEach(done => done())
    kanri.fake.delay = request => request.method === 'POST' || !request.path.includes('/items') || kanri.free
      ? undefined : new Promise(done => waits.push(done))
  })
  await poll(page)
  await dialog(page, 'a').getByLabel('進捗率').fill('85')
  await page.evaluate(() => {
    kanri.free = true
    const button = document.querySelector('[data-action=save]')
    button.click()
    button.click()
  })
  await has(row(page, 'a', 3), '85%')
  await page.evaluate(() => kanri.release())
  await has(row(page, 'a', 3), '85%')
  assert.equal(await page.evaluate(() => kanri.fake.requests.filter(r => r.method === 'POST').length), 1)
})

test('保存できたか不明なときは、確認を促して再送しない', async () => {
  const page = await open({ users: { a: 1 } })
  await row(page, 'a', 3).click()
  await page.evaluate(() => { kanri.fake.fail = request => request.method === 'POST' ? 0 : undefined })
  await action(page, 'a', 'save')
  await has(dialog(page, 'a').getByRole('alert'), '保存できたか確認できません')
  assert(await dialog(page, 'a').locator('[data-action=save]').isDisabled())
})

test('未保存の入力は、確認してから破棄する', async () => {
  const page = await open({ users: { a: 1 } })
  await row(page, 'a', 3).click()
  await dialog(page, 'a').getByLabel('進捗率').fill('61')
  await page.keyboard.press('Escape')
  await has(dialog(page, 'a').getByRole('alert'), '保存していない入力')
  await page.getByRole('button', { name: '入力を破棄して閉じる' }).click()
  assert.equal(await page.locator('#a dialog').count(), 0)
})

test('業務名や報告に含まれるHTMLを実行しない', async () => {
  const page = await open({ users: { a: 1 } })
  await shown(row(page, 'a', 3))
  const attack = '<img src=x onerror="window.hacked=1">'
  await page.evaluate(value => kanri.fake.edit(3, { title: value, report: value, request: value }), attack)
  await poll(page)
  await has(row(page, 'a', 3), attack)
  await row(page, 'a', 3).click()
  await has(dialog(page, 'a'), attack)
  assert.equal(await page.evaluate(() => window.hacked), undefined)
})

test('T11 見た目の選択を保持し、狭い幅でも横にはみ出さない', async () => {
  for (const [name, viewport] of [['pc', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }], ['small', { width: 320, height: 640 }]]) {
    const page = await open({ query: '', viewport })
    const list = page.locator('#app .kr-row').first()
    const shot = async label => shots && name !== 'small' && page.screenshot({ path: `${shots}/${name}-${label}.png` })
    const fits = async label => {
      const width = await page.evaluate(() => document.documentElement.scrollWidth)
      assert(width <= viewport.width, `${name} ${label}: ${width}px`)
      await shot(label)
    }
    await shown(list)
    await fits('list')
    for (const [tab, label] of [['担当者別', 'people'], ['カレンダー', 'calendar']]) {
      await page.getByRole('tab', { name: tab }).click()
      await fits(label)
    }
    await page.getByRole('tab', { name: '業務一覧' }).click()
    await page.locator('.kr-bell').click()
    await fits('notices')
    await page.keyboard.press('Escape')
    if (name === 'pc') await page.locator('[data-focus=theme-dark]').click()
    else await page.getByRole('combobox', { name: '見た目' }).selectOption('dark')
    await page.reload()
    await shown(list)
    assert.equal(await page.locator('#app').getAttribute('data-theme'), 'dark')
    await fits('dark')
    await page.locator('[data-focus="task-3"]').click()
    await fits('dark-detail')
    assert.deepEqual(page.errors, [])
  }
})

test('T12 501件では一部取得を警告する', async () => {
  const page = await open({ users: { a: 1 } })
  await shown(row(page, 'a', 3))
  await page.evaluate(() => { while (kanri.fake.items.length < 501) kanri.fake.add({ title: '架空の業務' }) })
  await poll(page)
  await has(page.locator('#a .kr-banner'), '500件')
  assert.equal(await page.locator('#a .kr-row').count(), 500)
})

const results = await Promise.allSettled(tests.map(([, run]) => run()))
let failed = 0
results.forEach((result, index) => {
  const passed = result.status === 'fulfilled'
  if (!passed) failed++
  console.log(`${passed ? '合格' : '不合格'}　${tests[index][0]}`)
  if (!passed) console.log(result.reason?.stack ?? result.reason)
})
await browser.close()
await preview.stop()
console.log(`${tests.length - failed} / ${tests.length} 件合格`)
process.exit(failed ? 1 : 0)
