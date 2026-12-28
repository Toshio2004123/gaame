// 1つのHTMLにまとめる。  node build.mjs  →  dist/index.html
// esbuild は Teams 版のものを使う。先に ../teams で npm ci を実行する。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { buildSync } = createRequire(new URL('../teams/package.json', import.meta.url))('esbuild')
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const { outputFiles: [script] } = buildSync({
  entryPoints: ['src/main.ts'], bundle: true, write: false, target: 'es2020', charset: 'utf8', tsconfigRaw: {}, logLevel: 'warning'
})
if (/<\/script/i.test(script.text)) throw new Error('スクリプトの途中でHTMLが閉じてしまいます')
mkdirSync('dist', { recursive: true })
writeFileSync('dist/index.html', readFileSync('src/index.html', 'utf8')
  .replace('<script src="main.js"></script>', () => `<script>\n${script.text}</script>`))
console.log('dist/index.html を作成しました')
