// それぞれ1つのHTMLにまとめる。  node build.mjs
//   dist/index.html      Claude のページとして公開する版
//   dist/かんりくん.html  ファイルのまま配り、Teams の共有フォルダに保存する版
// esbuild は Teams 版のものを使う。先に ../teams で npm ci を実行する。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { buildSync } = createRequire(new URL('../teams/package.json', import.meta.url))('esbuild')
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const page = readFileSync('src/index.html', 'utf8')
mkdirSync('dist', { recursive: true })

function build(entry, html, output) {
  const { outputFiles: [script] } = buildSync({
    entryPoints: [entry], bundle: true, write: false, target: 'es2020', charset: 'utf8', tsconfigRaw: {}, logLevel: 'warning'
  })
  if (/<\/script/i.test(script.text)) throw new Error('スクリプトの途中でHTMLが閉じてしまいます')
  writeFileSync(output, html.replace('<script src="main.js"></script>', () => `<script>\n${script.text}</script>`))
  console.log(`${output} を作成しました`)
}
build('src/main.ts', page, 'dist/index.html')
build('src/shared-main.ts', page.replace(/<meta name="claude:search".*\n/, '')
  .replace('<div id="app"></div>', () => readFileSync('src/shared.html', 'utf8').trim()), 'dist/かんりくん.html')
