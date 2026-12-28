// 架空データのプレビューを起動する。  npm run preview  →  http://127.0.0.1:4173
import { fileURLToPath, pathToFileURL } from 'node:url'
import { context } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))

export async function startPreview(port = 0) {
  const build = await context({
    absWorkingDir: root, entryPoints: ['preview/main.ts'], bundle: true, write: false,
    outdir: 'preview', target: 'es2019', logLevel: 'warning', tsconfigRaw: {}
  })
  const server = await build.serve({ host: '127.0.0.1', port, servedir: 'preview' })
  return { url: `http://127.0.0.1:${server.port}/`, stop: () => build.dispose() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await startPreview(Number(process.env.PORT) || 4173)
  console.log(`プレビュー　${url}\n別の利用者で開く　${url}?user=2　　初回の準備画面　${url}?setup`)
}
