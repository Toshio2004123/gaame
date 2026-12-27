// Dev-only entry point for local testing. Disposable data, no connection to hosted databases, keys or uploads.
import {createServer} from 'node:http'
import {Readable} from 'node:stream'
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {Database,Bucket} from '../test/adapter.mjs'

const arg=flag=>{const index=process.argv.indexOf(flag);return index>0?process.argv[index+1]:undefined}
const port=Number(arg('--port')||process.env.PORT||3000)
const host=arg('--host')||'127.0.0.1'
const previewCode=process.env.KANRI_PREVIEW_CODE||randomBytes(24).toString('base64url')
const binding={
 DB:new Database(),BUCKET:new Bucket(),
 KANRI_FIRST_HASH:createHash('sha256').update(previewCode).digest('hex'),
 KANRI_PASSWORD_PEPPER:randomBytes(32).toString('hex')
}
const source=readFileSync('dist/server/index.js','utf8')
const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default
const context={waitUntil:task=>task.catch(()=>{})}
createServer(async (req,res)=>{
 try{
   const aborted=new AbortController()
   res.once('close',()=>aborted.abort())
   const origin=(req.headers['x-forwarded-proto']||'http')+'://'+(req.headers['x-forwarded-host']||req.headers.host)
   const config={method:req.method,headers:req.headers,signal:aborted.signal}
   if(req.method==='POST')Object.assign(config,{body:Readable.toWeb(req),duplex:'half'})
   const response=await worker.fetch(new Request(new URL(req.url,origin),config),binding,context)
   res.writeHead(response.status,Object.fromEntries(response.headers))
   if(response.body)Readable.fromWeb(response.body).pipe(res)
   else res.end()
 }catch{
   if(!res.headersSent)res.writeHead(500)
   res.end()
 }
}).listen(port,host,()=>{
 console.log('開発サーバー　http://'+host+':'+port)
 if(!process.env.KANRI_PREVIEW_CODE)console.log('開発用の初回登録コード　'+previewCode)
})
