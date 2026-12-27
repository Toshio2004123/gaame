import {Database,Bucket} from './adapter.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
const raw=readFileSync('dist/server/index.js','utf8')
const worker=(await import('data:text/javascript;base64,'+Buffer.from(raw).toString('base64'))).default
const base='https://studio.invalid'
const code=randomBytes(18).toString('base64url'),pass=randomBytes(16).toString('base64url')
const env={DB:new Database(),BUCKET:new Bucket(),KANRI_FIRST_HASH:createHash('sha256').update(code).digest('hex'),KANRI_PASSWORD_PEPPER:randomBytes(24).toString('hex')}
const waits=[],ctx={waitUntil:p=>waits.push(p)}
const request=async (user,path,body=null,h={},signal=null)=>{
 const headers={origin:base,...(user.cookie?{cookie:user.cookie}:{}),...(body?{'x-kanri':'1','content-type':'application/json'}:{}),...h}
 const req=new Request(base+path,{method:body?'POST':'GET',headers,body:body?(typeof body==='string'?body:JSON.stringify(body)):null,signal})
 const res=await worker.fetch(req,env,ctx)
 if(res.headers.has('set-cookie')){
   const value=res.headers.get('set-cookie')
   assert.match(value,/HttpOnly.*SameSite=Strict.*Secure/)
   user.cookie=value.split(';')[0]
 }
 return res
}
async function api(u,op,body=null,status=200){
 const r=await request(u,'/api/'+op,body)
 const obj=await r.json()
 assert.equal(r.status,status,op+' '+(obj.error||r.status))
 return obj
}
async function test(){
const owner={},member={},guest={},other={},outsider={}
assert.deepEqual(await api(guest,'view'),{auth:false,setup:true})
assert.equal((await request(guest,'/example')).status,303)
assert.equal((await request(guest,'/example.js')).status,404)
assert.equal((await request(guest,'/api/events')).status,401)
assert.equal((await request(guest,'/api/mutate',{op:'read',all:true})).status,401)
assert.equal((await request(guest,'/api/login',{login:'foo',password:'x'},{origin:'https://else.invalid'})).status,403)
const landing=await(await request(guest,'/')).text()
assert.match(landing,/かんりくん/)
assert.match(landing,/manifest.webmanifest/)
const manifest=await(await request(guest,'/manifest.webmanifest')).json()
assert.equal(manifest.display,'standalone')
for(const icon of manifest.icons){
 const r=await request(guest,icon.src)
 assert.equal(r.headers.get('Content-Type'),'image/png')
 assert.equal(new DataView(await r.arrayBuffer()).getUint32(0),0x89504e47)
}
const sw=await request(guest,'/sw.js')
assert.match(sw.headers.get('Content-Type'),/javascript/)
assert.match(await sw.text(),/showNotification/)
await api(guest,'push',{op:'status'},401)
assert(!landing.includes('チラシ'))
const js=await(await request(guest,'/app.js')).text()
assert(!js.includes(code)&&!js.includes(pass)&&!js.includes('KANRI_PASSWORD_PEPPER'))
await api(guest,'join',{code:'no',password:pass,login:'abc',name:'Test'},403)
const input={login:'admin01',password:pass,name:'管理者',dept:'本部',code}
const admin=await api(owner,'join',input)
assert.equal(admin.users[0].role,'admin')
assert.equal(admin.items.length,0)
assert.equal(admin.me,admin.users[0].id)
assert.equal((await request(owner,'/example')).status,303)
assert.equal((await request(owner,'/example.js')).status,404)
assert.deepEqual(await api(guest,'view'),{auth:false,setup:false})
await api(guest,'join',{...input,login:'other'},403)
await api(guest,'login',{login:'admin01',password:'incorrect'},401)
console.log('Login page, access before setup, first admin and one-time registration code OK')
assert.match(admin.newBackup,/^[a-f0-9]{4}(-[a-f0-9]{4}){7}$/)
assert(!JSON.stringify(await api(owner,'view')).includes(admin.newBackup))
assert(!js.includes('サンプルを初期化')&&!js.includes('見本を開く'))
assert(js.includes('パスワードを忘れた方'))
const named={op:'addUser',name:'担当者',dept:'制作',role:'member'}
for(const op of ['invite','addUser']){
 await api(owner,'team',{...named,op,login:'member01'},400)
 await api(owner,'team',{...named,op,password:pass},400)
}
await api(owner,'team',{...named,name:'   '},400)
assert.equal((await api(owner,'view')).invites.length,0)
const a=await api(owner,'team',named)
assert.equal(a.view.invites.length,1)
assert(!JSON.stringify(a.view).includes(a.invite))
assert(!Object.hasOwn(a.view.invites[0],'login'))
assert.equal(a.view.invites[0].legacy,false)
assert.equal(a.view.users.length,1)
await api(owner,'join',{code:a.invite,login:'member01',password:pass},403)
await api(guest,'join',{code:a.invite,password:pass},400)
await api(guest,'join',{code:a.invite,login:'x!',password:pass},400)
await api(guest,'join',{code:a.invite,login:'  ADMIN01 ',password:pass},409)
assert.equal((await api(owner,'view')).invites.length,1)
const user=await api(member,'join',{code:a.invite,login:'MEMBER01',name:'ignored',dept:'ignored',role:'admin',password:pass})
assert.equal(user.login,'member01')
assert.equal(user.users.at(-1).name,'担当者')
assert.equal(user.users.at(-1).role,'member')
assert.equal(user.users.at(-1).dept,'制作')
assert(!user.invites&&!user.users[0].login)
assert.equal((await api(owner,'view')).invites.length,0)
assert.equal((await api(owner,'view')).users.find(u=>u.id===user.me).login,'member01')
await api(guest,'join',{code:a.invite,login:'member01',password:pass},403)
const revoked=await api(owner,'team',{op:'invite',dept:'企画'})
const disabled=await api(owner,'team',{op:'cancelInvite',ref:revoked.view.invites[0].ref})
assert.equal(disabled.invites.length,0)
await api(guest,'join',{name:'fail',login:'fail',password:pass,code:revoked.invite},403)
const second=await api(other,'login',{login:'admin01',password:pass})
assert.equal(second.me,admin.me)
const {invite}=await api(owner,'team',{op:'invite',dept:'企画'})
const third=await api(outsider,'join',{name:'閲覧者',login:'observer',password:pass,code:invite,role:'admin',dept:'ignored'})
assert.equal(third.users.at(-1).dept,'企画')
assert.equal(third.users.at(-1).role,'member')
assert(!third.users.some(u=>'login' in u))
await api(guest,'join',{name:'fail',login:'fail',password:pass,code:invite},403)
await api(member,'team',{op:'invite',dept:'企画'},403)
await api(member,'team',named,403)
console.log('IDs chosen only by joining users, no preassignment, duplicate retry and role checks OK')

// A legacy pre-assigned link cannot be used, disclosed or reserve the old ID.
const legacyCode=randomBytes(32).toString('hex'),legacyRef=randomBytes(16).toString('hex')
env.DB.db.prepare(`INSERT INTO kr_invitations(digest,department,expiry,ref,issuer,login,employee,role)
 VALUES(?,?,?,?,?,?,?,?)`).run(createHash('sha256').update(legacyCode).digest('hex'),'制作',Date.now()+600000,legacyRef,admin.me,'legacy-user','旧招待','admin')
const legacy=(await api(owner,'view')).invites.find(i=>i.ref===legacyRef)
assert(legacy.legacy&&!Object.hasOwn(legacy,'login'))
for(const login of ['legacy-user','different']){
 const refused=await api(guest,'join',{code:legacyCode,login,password:pass},403)
 assert.match(refused.error,/再発行/)
}
const modern=await api(owner,'team',{...named,name:'再招待'})
const accepted=await api({},'join',{code:modern.invite,login:'legacy-user',password:pass})
assert.equal(accepted.login,'legacy-user')
assert.equal(accepted.users.at(-1).role,'member')
assert.equal((await api(owner,'team',{op:'cancelInvite',ref:legacyRef})).invites.length,0)

// Concurrent redemptions must preserve the losing invite to retry a different ID.
const tickets=[]
for(const name of ['参加者A','参加者B'])tickets.push((await api(owner,'team',{...named,name})).invite)
const acceptedResponses=await Promise.all(tickets.map((code,i)=>request({},'/api/join',{code,login:i?'new_user':'NEW_USER',password:pass})))
assert.deepEqual(acceptedResponses.map(r=>r.status).sort(),[200,409])
const loser=acceptedResponses.findIndex(r=>r.status===409)
await api({},'join',{code:tickets[loser],login:'new_user2',password:pass})
const singleUse=(await api(owner,'team',named)).invite
const sameTicket=await Promise.all(['ticket-a','ticket-b'].map(login=>request({},'/api/join',{code:singleUse,login,password:pass})))
assert.deepEqual(sameTicket.map(r=>r.status).sort(),[200,403])
assert.equal((await api(owner,'view')).invites.length,0)
console.log('Legacy links require reissue without reserving IDs. Concurrent ID and invitation checks OK')

// Only a reauthenticated administrator may issue an admin invite. The recipient chooses their ID.
const inviteAdmin=current=>request(owner,'/api/team',{...named,name:'追加管理者',role:'admin',current},{'cf-connecting-ip':'192.0.2.8'})
assert.equal((await inviteAdmin('')).status,403)
const adminInvite=await inviteAdmin(pass)
assert.equal(adminInvite.status,200)
const adminTicket=(await adminInvite.json()).invite
const invited=await api({},'join',{code:adminTicket,login:'new.admin',password:pass,role:'member'})
assert.equal(invited.login,'new.admin')
assert.equal(invited.users.at(-1).role,'admin')
assert.equal(invited.users.at(-1).name,'追加管理者')
await api(owner,'team',{op:'renameLogin',id:user.me,login:'different'},400)
assert.equal((await api(member,'view')).login,'member01')
assert.equal((await api(member,'view')).cat,'walk')
for(const mode of ['off','sit','walk']){
 const updated=await api(owner,'mutate',{op:'cat',mode})
 assert.equal(updated.view.cat,mode)
 assert.equal((await api(other,'view')).cat,mode)
 assert.equal((await api(member,'view')).cat,'walk')
}
console.log('Cat display preferences sync between sessions and stay private to each account')
const controller=new AbortController()
const stream=await request(member,'/api/events',null,{},controller.signal)
const reader=stream.body.getReader()
const dec=new TextDecoder()
async function getSignal(){
 let s=''
 for(let n=0;n<8;n++){
  const r=await reader.read();if(r.done)break
  s+=dec.decode(r.value);if(s.includes('data: update'))return s
 }
 throw Error('Did not receive change signal')
}
await getSignal()
const start=Date.now()
const up=await (await request(owner,'/api/file','テスト画像です',{'content-length':String(Buffer.byteLength('テスト画像です')),'x-file-name':encodeURIComponent('見本資料.txt'),'content-type':'text/plain'})).json()
assert(up.id)
const due=Date.now()+96*3600000
const make={op:'create',kind:'task',title:'限定の依頼',body:'秘密の内容',notes:'共有メモ',assignees:[user.me],reviewers:[admin.me],access:'people',due,fileIds:[up.id]}
const task=await api(owner,'mutate',make)
const id=task.result.id
const pulse=await getSignal()
assert(!pulse.includes('限定')&&!pulse.includes(id))
controller.abort();await reader.cancel()
console.log('Automatic updates across clients OK in',Date.now()-start,'ms')
const outsiderView=await api(outsider,'view')
assert.equal(outsiderView.hidden,true)
assert.equal(outsiderView.items.length,0)
assert.equal(outsiderView.notifications.length,0)
assert(!JSON.stringify(outsiderView).includes('秘密'))
const url='/api/file/'+up.id
assert.equal((await request(guest,url)).status,401)
assert.equal((await request(outsider,url)).status,404)
assert.equal(await(await request(member,url)).text(),'テスト画像です')
const edit=task.view.items[0]
await api(owner,'mutate',{...edit,op:'edit',allow:[third.me]})
assert.equal(await(await request(outsider,url)).text(),'テスト画像です')
const fresh=(await api(owner,'view')).items[0]
await api(owner,'mutate',{...fresh,op:'edit',allow:[]})
assert.equal((await request(outsider,url)).status,404)
assert.equal((await api(outsider,'view')).items.length,0)
console.log('Attachment download, audience changes, revocation and hidden items OK')
await api(member,'mutate',{id,op:'start'})
const sub=await api(member,'mutate',{id,op:'submit',text:'初稿',mentions:[admin.me],due})
const old=sub.view.items[0].parts[0].sub
await api(owner,'mutate',{id,op:'return',text:'修正お願いします',due,ref:old})
await api(other,'mutate',{id,op:'approve',ref:old},400)
const newVersion=await api(member,'mutate',{id,op:'submit',text:'修正しました',mentions:[admin.me],due})
const ref=newVersion.view.items[0].parts[0].sub
const decisions=await Promise.all([owner,other].map(u=>request(u,'/api/mutate',{id,op:'approve',ref})))
assert.deepEqual(decisions.map(r=>r.status).sort(),[200,400])
const final=await api(member,'view')
assert.equal(final.items[0].parts[0].state,'done')
assert.equal(final.items[0].timeline.filter(e=>e.type==='approve').length,1)
console.log('Report, return, resubmission and simultaneous decision protection OK')
const burstCount=16
const burst=await Promise.all(Array.from({length:burstCount},(_,k)=>request([member,owner,other][k%3],'/api/mutate',{op:'comment',id,text:'連絡事項'+k})))
assert.equal(burst.filter(r=>r.status===200).length,burstCount)
const burstRows=(await api(owner,'view')).items[0].timeline.filter(e=>e.text.startsWith('連絡事項'))
assert.equal(burstRows.length,burstCount)
assert.equal(new Set(burstRows.map(e=>e.text)).size,burstCount)
console.log('Burst of 16 simultaneous writes retained exactly once')
const long='長文の確認🐈'.repeat(26000)
await api(member,'mutate',{id,op:'comment',text:long})
assert.equal((await api(owner,'view')).items[0].timeline.at(-1).text,long)
const outputs=await Promise.all([owner,other,member].map((u,k)=>api(u,'mutate',{id,op:'comment',text:'同時コメント'+k})))
assert.equal(outputs.length,3)
const updated=await api(owner,'view')
assert.equal(updated.items[0].timeline.filter(e=>e.text.startsWith('同時コメント')).length,3)
console.log('Large text and concurrent writes without lost updates OK')
// Force only this in-memory fixture's schedule across a boundary.
const recurring=await api(owner,'mutate',{...make,title:'定期の業務',repeatFreq:'daily',fileIds:[]})
const sql=env.DB.db
const chunks=sql.prepare('SELECT data FROM kr_parts ORDER BY n').all()
const state=JSON.parse(chunks.map(a=>a.data).join(''))
const parent=state.items.find(x=>x.id===recurring.result.id)
parent.repeat.anchor-=86400000
parent.repeat.next-=86400000
sql.exec('DELETE FROM kr_parts')
const serialized=JSON.stringify(state)
sql.prepare('INSERT INTO kr_parts(n,data) VALUES(0,?)').run(serialized)
const requests=await Promise.all([owner,member,other].map(u=>api(u,'view')))
for(const view of requests){
 assert.equal(view.items.filter(x=>x.title==='定期の業務').length,2)
}
assert.equal((await api(outsider,'view')).items.length,0)
assert.equal((await api(owner,'view')).items.filter(x=>x.title==='定期の業務').length,2)
console.log('Recurring schedule creates one copy on concurrent views, with the original audience')
const freshPass=()=>randomBytes(17).toString('base64url')
const member2={},member3={}
await api(member2,'login',{login:'member01',password:pass})
const resetRequest={op:'reset',id:user.me,current:pass}
const targetLogin='member01'
const issue=()=>api(owner,'team',resetRequest)
const use=(token,password,login=targetLogin)=>({login,kind:'reset',password,code:token})
const recoverWith=(login,code,password)=>({login,kind:'backup',code,password})
await api(outsider,'team',resetRequest,403)
await api(owner,'team',{...resetRequest,current:freshPass()},403)
await api(owner,'team',{...resetRequest,id:admin.me},403)
const rejected=await issue()
const wrong=await api(guest,'recover',use(rejected.reset,freshPass(),'observer'),403)
assert(!JSON.stringify(wrong).includes('observer'))
assert.equal(rejected.view.users.find(u=>u.id===user.me).resetUntil,rejected.expiry)
assert(Math.abs(rejected.expiry-Date.now()-1800000)<3000)
assert(!JSON.stringify(rejected.view).includes(rejected.reset))
assert(!JSON.stringify(await api(member,'view')).includes('resetUntil'))
await api(owner,'team',{op:'cancelReset',id:user.me})
await api(guest,'recover',use(rejected.reset,freshPass()),403)
const expiry=await issue()
env.DB.db.prepare("UPDATE kr_account_keys SET expiry=? WHERE kind='reset' AND uid=?").run(Date.now()-1,user.me)
await api(guest,'recover',use(expiry.reset,freshPass()),403)
const before=await issue()
const active=await issue()
const mPass=freshPass()
await api(guest,'recover',use(before.reset,mPass),403)
const results=await Promise.all([{},{}].map(g=>request(g,'/api/recover',use(active.reset,mPass))))
assert.deepEqual(results.map(r=>r.status).sort(),[200,403])
const changed=await results.find(r=>r.status===200).json()
assert(changed.newBackup&&changed.newBackup!==user.newBackup)
await api(guest,'recover',use(active.reset,freshPass()),403)
await api(guest,'recover',recoverWith('member01',user.newBackup,freshPass()),403)
for(const m of [member,member2])assert.equal((await api(m,'view')).auth,false)
await api(guest,'login',{login:'member01',password:pass},401)
const newView=await api(member,'login',{login:'member01',password:mPass})
assert.equal(newView.me,user.me)
assert.equal(newView.login,'member01')
assert.equal(newView.items[0].parts[0].state,'done')
const profile=await api(member,'account-history')
assert(profile.history.every(e=>e.target===user.me))
assert(profile.history.some(e=>e.kind==='resetUsed'))
assert(!JSON.stringify(profile).includes(active.reset))
await api(guest,'account-history',null,401)
console.log('Admin reset: reauthentication, binding, 30min, revoke/replace, atomic one-use, session invalidation and recovery OK')
const newSelf=freshPass()
const backupEvent=await api(guest,'recover',recoverWith('member01',changed.newBackup,newSelf))
assert(backupEvent.newBackup!==changed.newBackup)
assert.equal((await api(member,'view')).auth,false)
await api(guest,'recover',recoverWith('member01',changed.newBackup,freshPass()),403)
await api(member,'login',{login:'member01',password:newSelf})
const oldAdmin=admin.newBackup
const replacement=await api(owner,'backup',{current:pass})
const rootPw=freshPass()
await api(guest,'recover',recoverWith('admin01',oldAdmin,rootPw),403)
const self=await api(guest,'recover',recoverWith('admin01',replacement.newBackup,rootPw))
assert(self.newBackup!==replacement.newBackup)
assert.equal((await api(owner,'view')).auth,false)
assert.equal((await api(other,'view')).auth,false)
await api(guest,'recover',recoverWith('admin01',replacement.newBackup,rootPw),403)
await api(owner,'login',{login:'admin01',password:rootPw})
await api(other,'login',{login:'admin01',password:rootPw})
const toPersist=env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'kr_%'").all().map(t=>env.DB.db.prepare('SELECT * FROM '+t.name).all())
const stored=JSON.stringify(toPersist)
for(const value of [rootPw,pass,mPass,newSelf,oldAdmin,oldAdmin.replaceAll('-',''),code,a.invite,active.reset,changed.newBackup,self.newBackup,self.newBackup.replaceAll('-','')])assert(!stored.includes(value))
console.log('Employee and sole administrator self-recovery, code rotation, operation history and no raw account secrets in DB OK')
const next=randomBytes(18).toString('hex')
await api(owner,'password',{current:rootPw,password:next})
assert.equal((await api(other,'view')).auth,false)
await api(guest,'login',{login:'admin01',password:pass},401)
await api(other,'login',{login:'admin01',password:next})
const lockout=await api(owner,'team',{op:'reset',id:user.me,current:next})
assert.equal((await request(owner,'/api/mutate',{op:'cat',mode:'off'},{'x-kanri-user':user.me})).status,401)
await api(owner,'team',{op:'enabled',id:user.me,active:false})
const afterPause=(await api(owner,'team',{...named,name:'異動者'})).invite
await api(guest,'join',{code:afterPause,login:'MEMBER01',password:pass},409)
await api({},'join',{code:afterPause,login:'member02',password:pass})
const resetAfter=await request(guest,'/api/recover',use(lockout.reset,freshPass()),{'cf-connecting-ip':'192.0.2.7'})
assert.equal(resetAfter.status,403)
const blocked=await request(guest,'/api/recover',recoverWith('member01',backupEvent.newBackup,freshPass()),{'cf-connecting-ip':'192.0.2.7'})
assert.equal(blocked.status,403)

assert.equal((await api(member,'view')).auth,false)
assert.equal((await request(member,url)).status,401)
await api(owner,'logout',{})
assert.equal((await api(owner,'view')).auth,false)
console.log('Account suspension, password change and logout OK')
await Promise.all(waits)
}
try{await test()}catch(e){console.error(e.message,String(e.stack).split('\n').filter(x=>!x.includes('data:text/javascript')).join('\n').slice(0,1300));process.exitCode=1}
