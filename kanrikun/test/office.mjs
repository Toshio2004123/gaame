// Local workerd + Miniflare with ephemeral D1/R2. No deployment or external requests.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const origin='https://kanri.test'
const first=randomBytes(24).toString('base64url')
const app=new Miniflare(convertV4MiniflareOptions({
 modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-01-01',
 host:'127.0.0.1',d1Databases:['DB'],r2Buckets:['BUCKET'],verbose:false,
 bindings:{
  KANRI_ORIGIN:origin,KANRI_STORAGE_CAP_BYTES:'1000',
  KANRI_FIRST_HASH:createHash('sha256').update(first).digest('hex'),
  KANRI_PASSWORD_PEPPER:randomBytes(32).toString('hex')
 },
 outboundService:()=>new Response(null,{status:403})
}))
const users=Array.from({length:10},(_,i)=>({login:'employee'+i,password:randomBytes(16).toString('hex')}))
async function request(who,path,data,status=200){
 const file=path==='file',u=users[who],headers={origin}
 if(u?.cookie)headers.cookie=u.cookie
 if(u?.id)headers['x-kanri-user']=u.id
 if(data)Object.assign(headers,{'content-type':file?'application/octet-stream':'application/json','x-kanri':'1'})
 if(file)Object.assign(headers,{'x-file-name':'info.bin','x-file-size':String(data.length)})
 const response=await app.dispatchFetch(origin+'/api/'+path,{headers,method:data?'POST':'GET',body:data?(file?data:JSON.stringify(data)):null})
 if(response.headers.has('set-cookie'))u.cookie=response.headers.get('set-cookie').split(';')[0]
 const value=response.headers.get('Content-Type')?.includes('application/json')?await response.json():await response.text()
 assert.equal(response.status,status,path+' → '+response.status+' '+(value.error||''))
 return value
}
const upload=(n,expected)=>request(1,'file','A'.repeat(n),expected)
try{
 const db=await app.getD1Database('DB')
 for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()){
  const sql=readFileSync('drizzle/'+f,'utf8')
  await db.batch(sql.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s.trim())))
 }
 assert.equal((await request(null,'view')).setup,true)
 for(const [i,u] of users.entries()){
  const code=i?(await request(0,'team',{op:'addUser',name:'テスト'+i,role:'member'})).invite:first
  const data=await request(i,'join',{name:'テスト'+i,login:u.login,password:u.password,code})
  u.id=data.me
  assert.ok(u.id)
 }
 assert.equal((await request(0,'view')).users.length,10)
 await request(1,'usage',null,403)
 await request(null,'usage',null,401)
 const due=Date.now()+86400000
 const {result:{id}}=await request(0,'mutate',{op:'create',kind:'task',assignees:[users[1].id],reviewers:[users[0].id],title:'権限確認',access:'people',due})
 const checks=await Promise.all(users.map((u,i)=>request(i,'view')))
 for(const [i,v] of checks.entries()){
  assert.equal(v.items.length,i<2?1:0)
  if(i>=2)assert(!JSON.stringify(v).includes('権限確認'))
 }
 const file=await upload(800)
 assert.equal((await request(0,'usage')).level,80)
 const sub=await request(1,'mutate',{id,op:'submit',text:'完了報告',fileIds:[file.id],mentions:[users[0].id],due})
 const ref=sub.view.items[0].parts[0].sub
 assert.equal((await request(0,'file/'+file.id)).length,800)
 assert.equal((await request(1,'file/'+file.id)).length,800)
 for(let i=2;i<users.length;i++)await request(i,'file/'+file.id,null,404)
 await request(null,'file/'+file.id,null,401)
 await request(0,'mutate',{id,op:'approve',ref})
 assert.equal((await request(1,'view')).items[0].parts[0].state,'done')
 await upload(100)
 assert.equal((await request(0,'usage')).level,90)
 await upload(101,507)
 await upload(100)
 const total=await request(0,'usage')
 assert.equal(total.storage.used,1000)
 assert.equal(total.level,100)
 assert(total.actual.requests>0&&total.actual.readRows>0&&total.actual.writtenRows>0)
 assert(total.actual.dbBytes>0)
 await db.prepare('UPDATE kr_uploads SET created=1').run()
 const service=await app.getWorker()
 await service.scheduled({cron:'*/5 * * * *'})
 const clean=await request(0,'usage')
 assert.equal(clean.storage.used,800)
 assert(clean.job>0)
 assert.equal((await request(0,'file/'+file.id)).length,800)
 console.log('Local workerd OK. Ten independent accounts, scoped access, submission, R2 downloads, approval, quota warnings and cap, D1 counters, scheduled cleanup and retention.')
}finally{await app.dispose()}
