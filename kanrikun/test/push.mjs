// All network and platform operations are stubbed. No real endpoint is contacted.
import {Database} from './adapter.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=file=>readFileSync('src/'+file,'utf8')
const db=new Database(),env={DB:db,KANRI_ORIGIN:'https://site.invalid'}
db.db.exec('PRAGMA foreign_keys=ON')
let scans=0
const prepare=db.prepare.bind(db)
db.prepare=q=>{
  if(q.includes('SELECT d.*,s.expiry'))scans++
  return prepare(q)
}
const sql=(q,...params)=>db.db.prepare(q).run(...params)
const one=(q,...params)=>db.db.prepare(q).get(...params)
let instant=Date.parse('2026-01-01T01:10:00Z')
class Clock extends Date{static now(){return instant}}
const calls=[]
let status=201
const fakeFetch=async(url,options)=>{
  calls.push({url,...options})
  return new Response(null,{status,headers:{'Retry-After':'45'}})
}
const code=['social.js','core.js','push-api.mjs','worker.mjs'].map(read).join('\n').split('export default')[0]
const {Core,pushApi,flushPush,validPushEndpoint,serve,cookie,hash}=new Function('fetch','Date','module',code+'\nreturn {Core,pushApi,flushPush,validPushEndpoint,serve,cookie,hash}')(fakeFetch,Clock,undefined)
const workspace=Core.init()
const owner=Core.member('A','admin'),member=Core.member('B'),other=Core.member('C')
workspace.users.push(owner,member,other)
const {id}=Core.apply(workspace,owner.id,{op:'create',kind:'task',title:'Private task',assignees:[member.id],reviewers:[owner.id],access:'people',due:instant+72*3600000+5000})
sql('INSERT INTO kr_head(id,serial) VALUES(1,1)')
const session=u=>{
  const auth={uid:u.id,token:Core.id()+Core.id()}
  sql('INSERT OR IGNORE INTO kr_accounts(id,login,salt,proof) VALUES(?,?,?,?)',u.id,u.name,Core.id(),Core.id())
  sql('INSERT INTO kr_sessions(digest,uid,expiry) VALUES(?,?,?)',auth.token,auth.uid,instant+12*3600000)
  return auth
}
const first=session(member),second=session(other)
const req=new Request('https://site.invalid/api/push',{method:'POST'})
const api=async(op,auth=first,params={})=>(await pushApi(req,env,auth,{op,...params})).json()
const count=()=>one('SELECT count(*) AS N FROM kr_push_devices').N
let serial=1
const commit=()=>sql('UPDATE kr_head SET serial=? WHERE id=1',++serial)
const flush=()=>flushPush(env,workspace,serial)
const alpha='https://fcm.googleapis.com/fcm/send/Synthetic01:Abcd_Test-123'
const beta='https://web.push.apple.com/Aa0123_-98765abcde'
for(const url of [alpha,beta,'https://updates.push.services.mozilla.com/wpush/v2/aaaaaaaAAAAA123456_', 'https://wns2-bl2p.notify.windows.com/w/?token=aBcdefghijkABC1234567%3d'])assert.ok(validPushEndpoint(url),url)
for(const url of [false,{},'http://127.0.0.1/',alpha.replace('https','http'),alpha+'?',alpha+'#',alpha+'?r=https://ab.invalid',beta+'/../../private',alpha.replace('googleapis.com','googleapis.com.evil.invalid'),alpha.replace('fcm.google','secret@fcm.google'),alpha.replace('/fcm/send','/wrong/path'),alpha.replace('.com','.com:8443'),beta+'a'.repeat(4096),'https://wns2-bl2p.notify.windows.com/w/?token=abcdef0123456789&other=abc'])assert.equal(validPushEndpoint(url),false)
await assert.rejects(api('key',null),e=>e.status===401)
const [a,b]=await Promise.all([api('key'),api('key',second)])
assert.deepEqual(a,b)
assert.deepEqual(Object.keys(a),['key'])
const {key}=a,alphaSub={endpoint:alpha,key},betaSub={endpoint:beta,key}
await assert.rejects(api('on',first,{endpoint:'https://site.invalid/x',key}),e=>e.status===400)
await assert.rejects(api('on',first,{endpoint:alpha,key:'stale'}),e=>e.status===409)
instant+=100
await api('on',first,alphaSub)
await assert.rejects(api('on',second,alphaSub),e=>e.status===409)
await api('on',second,betaSub)
assert.equal(count(),2)
assert.equal((await api('status',first,alphaSub)).enabled,true)
assert.equal((await api('status',second,alphaSub)).enabled,false)
await assert.rejects(api('test',second,alphaSub),e=>e.status===403)
const add=(u=member)=>{
  const n={id:Core.id(),uid:u.id,by:owner.id,at:instant,item:id,message:'Private notice',kind:'request'}
  workspace.notices.push(n)
  commit()
  return n
}
add(other) // even a malformed notice must not reach a user excluded from this item
member.read.push(add().id)
await flush()
assert.equal(calls.length,0,'old, hidden and read notifications were skipped')
instant+=5000
await flushPush(env,workspace,serial-1)
assert.equal(calls.length,0,'stale revisions never send')
scans=0
await Promise.all([flush(),flush(),flush()])
await flush()
assert.equal(scans,1,'simultaneous refreshes reused a single scan')
assert.equal(calls.length,1,'only one delivery for the newly due reminder')
const sent=calls[0]
assert.equal(sent.url,alpha)
assert.equal(sent.body.byteLength,0)
assert.equal(sent.method,'POST')
assert.equal(sent.redirect,'error')
assert.equal(sent.headers.TTL,'90')
const [,jwt,publicKey]=/^vapid t=([^\s,]+), k=([^\s,]+)$/.exec(sent.headers.Authorization)
assert.equal(publicKey,key)
const [header,claims,signature]=jwt.split('.')
const bytes=s=>Buffer.from(s,'base64url')
assert.deepEqual(JSON.parse(bytes(header)),{typ:'JWT',alg:'ES256'})
const claim=JSON.parse(bytes(claims))
assert.equal(claim.aud,new URL(alpha).origin)
assert.equal(claim.exp,Math.floor(instant/1000)+3600)
assert.equal(claim.sub,env.KANRI_ORIGIN)
const verifier=await crypto.subtle.importKey('raw',bytes(key),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifier,bytes(signature),Buffer.from(header+'.'+claims)))
add()
sql('INSERT INTO kr_parts(n,data) VALUES(0,?)',JSON.stringify(workspace))
await Promise.all([flushPush(env),flushPush({DB:Object.create(db)})])
await flush()
assert.equal(calls.length,2,'same-millisecond notice was sent exactly once')
instant+=1
add()
status=429
await flush()
await flush()
assert.equal(calls.length,3)
assert.equal((await api('status',first,alphaSub)).problem,true)
instant+=45000
status=201
await flush()
await flush()
assert.equal(calls.length,4,'honored Retry-After')
assert.equal((await api('status',first,alphaSub)).problem,false)
assert.deepEqual(await api('test',first,alphaSub),{ok:true})
assert.equal(calls.length,5)
instant+=100
add()
sql('UPDATE kr_accounts SET active=0 WHERE id=?',member.id)
await flush()
sql('UPDATE kr_accounts SET active=1,salt=? WHERE id=?',Core.id(),member.id)
commit()
await flush()
assert.equal(calls.length,5,'inactive account or changed password')
await api('on',first,alphaSub)
sql('DELETE FROM kr_sessions WHERE digest=?',first.token)
assert.equal(count(),1,'logout removed subscription via FK')
await flush()
assert.equal(calls.length,5)
await api('off',second)
assert.equal(count(),0)
for(const code of [404,410]){
  const next=session(member)
  await api('on',next,alphaSub)
  instant++
  add()
  status=code
  await flush()
  assert.equal(count(),0,'expired endpoint removed')
  assert.equal(calls.length,code===404?6:7)
}
await api('on',session(member),alphaSub)
instant+=13*3600000
add()
await flush()
assert.equal(calls.length,7,'expired session cannot receive notifications')
assert.ok(calls.every(c=>c.url===alpha))

// Exercise the authenticated route using the Worker itself and synthetic cookies.
const raw=Core.id()+Core.id()
sql('INSERT INTO kr_sessions(digest,uid,expiry) VALUES(?,?,?)',await hash(raw),member.id,instant+3600000)
const headers={'x-kanri':'1',origin:'https://site.invalid','x-kanri-user':member.id,'content-type':'application/json',cookie:cookie(raw,3600).split(';')[0]}
const route=(path,body,override={})=>serve(new Request('https://site.invalid/api/'+path,{method:'POST',headers:{...headers,...override},body:JSON.stringify(body)}),env,{waitUntil(){}})
await assert.rejects(route('push',{op:'key'},{origin:'https://wrong.invalid'}),e=>e.status===403)
await assert.rejects(route('push',{op:'key'},{cookie:''}),e=>e.status===401)
await assert.rejects(route('push',{op:'key'},{'x-kanri-user':other.id}),e=>e.status===401)
assert.deepEqual(await (await route('push',{op:'key'})).json(),{key})
assert.deepEqual(await (await route('push',{op:'on',...betaSub})).json(),{enabled:true})
await route('logout',{})
assert.equal(one('SELECT count(*) AS n FROM kr_push_devices WHERE endpoint=?',beta).n,0)
assert.equal(calls.length,7)

// Service-worker display and activation are exercised with no browser or network.
const handlers={},messages=[],opens=[],displayed=[]
const worker={addEventListener:(type,fn)=>handlers[type]=fn,location:{origin:'https://site.invalid'},
  registration:{showNotification:(...args)=>displayed.push(args)},
  clients:{matchAll:async()=>[{url:'https://site.invalid/',focus:async()=>{},postMessage:x=>messages.push(x)}],openWindow:path=>opens.push(path)}}
new Function('self',read('sw.js'))(worker)
const fire=(type,fields)=>new Promise((resolve,reject)=>handlers[type]({...fields,waitUntil:p=>Promise.resolve(p).then(resolve,reject)}))
await fire('push',{data:{text:()=> 'Private notice'}})
assert.equal(displayed[0][0],'かんりくん')
assert.ok(!JSON.stringify(displayed).includes('Private'))
await fire('notificationclick',{notification:{close(){}}})
assert.deepEqual(messages,[{type:'open-notifications'}])
worker.clients.matchAll=async()=>[]
await fire('notificationclick',{notification:{close(){}}})
assert.deepEqual(opens,['/'])
assert.ok(!handlers.fetch)

// Permission can only be prompted after the user's explicit opt-in.
const ops=[]
const notification={permission:'default',async requestPermission(){ops.push('prompt');return 'granted'}}
let subscription=null
const registration={pushManager:{
  async getSubscription(){return subscription},
  async subscribe(options){
    ops.push('subscribe')
    assert.deepEqual(Buffer.from(options.applicationServerKey),bytes(key))
    assert.equal(options.userVisibleOnly,true)
    return subscription={endpoint:alpha,unsubscribe:async()=>ops.push('unsubscribe')}
  }}}
const nav={userAgent:'Browser',serviceWorker:{register:async url=>ops.push(url),ready:Promise.resolve(registration),getRegistration:async()=>registration,addEventListener(){}}}
const data={request:async (path,args)=>{assert.equal(path,'push');ops.push(args.op);return {key}}}
const client=new Function('navigator','window','Notification','Data','db','me',read('push.js')+'\nreturn {pushInstructions,pushConnect,pushDisconnect}')(nav,{isSecureContext:true,Notification:notification,PushManager:{}},notification,data,{},()=>member.id)
assert.equal(client.pushInstructions(),'')
assert.deepEqual(ops,[])
await client.pushConnect(member.id)
await client.pushDisconnect()
assert.deepEqual(ops,['prompt','key','/sw.js','subscribe','on','off','unsubscribe'])
notification.permission='granted'
subscription.options={applicationServerKey:bytes(key)}
let conflicts=0
const original=data.request
data.request=async(path,args)=>{
  if(args.op==='on'&&!conflicts++)throw Object.assign(new Error('previous login'),{status:409})
  return original(path,args)
}
await client.pushConnect(member.id)
assert.equal(conflicts,2)
assert.deepEqual(ops.slice(-5),['key','/sw.js','unsubscribe','subscribe','on'])
notification.permission='denied'
assert.match(client.pushInstructions(),/ブロック/)
console.log('Web Push offline checks passed — origin, VAPID, opt-in, delivery, visibility, retry, revocation and SW')
