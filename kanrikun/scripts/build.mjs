import { readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync } from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,dirname} from 'node:path'
import assert from 'node:assert/strict'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
process.chdir(root)
const read=src=>readFileSync(src,'utf8')
const client=[
  '(function(){ "use strict";',
  ...['social','core','icons','live','cat','shared','board','forms','thread','account','usage','planning','import','push','app'].map(f=>read('src/'+f+'.js')),
  '})();'
].join('\n')
const files={
 '/':read('src/base.html'),
 '/style.css':['style','pet','usage','planning','social','import'].map(n=>read('src/'+n+'.css')).join('\n'),
 '/favicon.svg':read('src/favicon.svg'),
 '/sw.js':read('src/sw.js'),
 '/manifest.webmanifest':read('src/manifest.webmanifest'),
 ...Object.fromEntries([192,512].map(n=>['/icon-'+n+'.png',readFileSync('src/icon-'+n+'.png').toString('base64')])),
 '/app.js':client
}
new Function(client)
assert(!/\bDEMO\b|操作見本|サンプルを初期化/.test(client))
const script=read('src/social.js')+'\n'+read('src/core.js')+'\nconst assets='+JSON.stringify(files)+';\n'+['import-api','push-api','storage','meter','worker'].map(f=>read('src/'+f+'.mjs')).join('\n')
const module=await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'))
assert.equal(typeof module.default.fetch,'function')
for(const name of ['server','drizzle'])mkdirSync('dist/'+name,{recursive:true})
writeFileSync('dist/server/index.js',script)
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')))copyFileSync('drizzle/'+file,'dist/drizzle/'+file)
console.log('Checked browser bundles and Worker ESM, built '+Buffer.byteLength(script)+' bytes.')
