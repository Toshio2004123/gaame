// Dedicated kanrikun sign-in. A visitor to the public login page has no workspace rights.
// The hosting environment supplies D1, R2 and secrets.
const hours=3600000, cookieKey='__Host-kanri_v1'
const encode=s=>new TextEncoder().encode(s)
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',encode(s)))
const random=()=>Core.id()+Core.id()
const now=()=>Date.now()
const fail=(message,status=400)=>{const e=new Error(message);e.kind='app';e.status=status;throw e}
const must=(ok,message,status=400)=>{if(!ok)fail(message,status)}
const sessionError='ログインし直してください。'
const safeHeaders={
 'Cache-Control':'private, no-store, max-age=0',
 'X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'no-referrer',
 'X-Frame-Options':'DENY',
 'Cross-Origin-Resource-Policy':'same-origin',
 'X-Robots-Tag':'noindex, nofollow, noarchive',
 'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'"
}
const result=(body,type,status=200,more={})=>new Response(body,{status,headers:{...safeHeaders,'Content-Type':type,...more}})
const json=(obj,code=200,headers={})=>result(JSON.stringify(obj),'application/json; charset=utf-8',code,headers)
const Q=(db,sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql)
const first=(db,sql,...args)=>Q(db,sql,...args).first()
const cookie=(raw,ttl)=>cookieKey+'='+raw+'; HttpOnly; SameSite=Strict; Path=/; Secure; Max-Age='+ttl
const loginName=s=>Core.clean(s).toLowerCase()
const newPassword=pw=>must(typeof pw==='string'&&pw.length>=10&&pw.length<=512,'パスワードは10〜512文字で指定してください。')
async function passwordProof(env,pw,salt){
 must(env.KANRI_PASSWORD_PEPPER,'ログイン設定を確認してください。',503)
 const key=await crypto.subtle.importKey('raw',encode(pw+'\x00'+env.KANRI_PASSWORD_PEPPER),'PBKDF2',false,['deriveBits'])
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations:100000},key,256))
}
async function sameProof(a,b){
 const key=await crypto.subtle.importKey('raw',encode(a),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const checkKey=await crypto.subtle.importKey('raw',encode(b),{name:'HMAC',hash:'SHA-256'},false,['verify'])
 const challenge=encode('kanrikun authentication')
 return crypto.subtle.verify('HMAC',checkKey,await crypto.subtle.sign('HMAC',key,challenge),challenge)
}
async function limit(env,request,scope,identity,cap){
 const db=env.DB,t=now()
 const ip=request.headers.get('cf-connecting-ip')||'shared'
 const bucket=await hash([scope,identity,ip].join('|'))
 const r=await first(db,`INSERT INTO kr_limits (bucket,until_at,requests) VALUES(?,?,1)
  ON CONFLICT(bucket) DO UPDATE SET requests=CASE WHEN until_at<? THEN 1 ELSE requests+1 END,
  until_at=CASE WHEN until_at<? THEN excluded.until_at ELSE until_at END RETURNING requests`,bucket,t+120000,t,t)
 must(r&&r.requests<=cap,'試行回数が多いため、2分ほど待ってから再度お試しください。',429)
}
async function session(req,db){
 const raw=(req.headers.get('cookie')||'').split(/;\s*/).find(k=>k.startsWith(cookieKey+'='))?.slice(cookieKey.length+1)||''
 if(!/^[a-f0-9]{64}$/.test(raw))return null
 const token=await hash(raw)
 const row=await ticket(db,token)
 return row?{...row,token}:null
}
function ticket(db,token){
 return first(db,`SELECT s.uid AS uid, h.serial AS serial, a.login AS login FROM kr_sessions s JOIN kr_accounts a ON a.id=s.uid JOIN kr_head h ON h.id=1 WHERE s.digest=? AND s.expiry>? AND a.active=1`,token,now())
}
async function login(env,uid,previous,proof,backup=''){
 const db=env.DB,raw=random(),digest=await hash(raw),t=now()
 // A revoked password must not establish a new session if sign-in was already in flight.
 const sql=[
  Q(db,'DELETE FROM kr_sessions WHERE digest=? OR expiry<=?',previous?.token||'',t),
  Q(db,'DELETE FROM kr_invitations WHERE expiry<=?',t),
  Q(db,'DELETE FROM kr_limits WHERE until_at<=?',t),
  Q(db,"DELETE FROM kr_account_keys WHERE kind='reset' AND expiry<=?",t),
  Q(db,'INSERT INTO kr_sessions(digest,uid,expiry) SELECT ?,id,? FROM kr_accounts WHERE id=? AND active=1 AND proof=?',digest,t+12*hours,uid,proof),
  Q(db,'UPDATE kr_accounts SET last_login=? WHERE id=? AND active=1 AND proof=?',t,uid,proof)
 ]
 await db.batch(sql)
 must(await ticket(db,digest),sessionError,401)
 const snap=await snapshot(db,uid)
 if(backup)snap.newBackup=backup
 return json(snap,200,{'Set-Cookie':cookie(raw,12*3600)})
}
// The serial guards a transaction. Internal revisions never leave the server.
async function loadWorkspace(db){
 const [head,body]=await db.batch([Q(db,'SELECT serial FROM kr_head WHERE id=1'),Q(db,'SELECT n,data FROM kr_parts ORDER BY n')])
 const serial=head.results[0]?.serial||0
 const parts=body.results.map(r=>r.data)
 if(!serial&&parts.length)throw Error('Inconsistent data')
 const work=serial?JSON.parse(parts.join('')):Core.init()
 return {serial,parts,work}
}
function segments(work){
 const data=JSON.stringify(work),chunks=[]
 let start=0
 while(start<data.length){
   let end=Math.min(start+60000,data.length)
   if(end<data.length&&/[\uD800-\uDBFF]/.test(data[end-1]))end--
   chunks.push(data.slice(start,end));start=end
 }
 return chunks
}
function guard(db,state,credential){
 if(!state.serial)return Q(db,'INSERT INTO kr_head(id,serial) VALUES(1,1)')
 // The CHECK on serial aborts and rolls back the whole D1 batch if an intervening write won.
 return credential?Q(db,`UPDATE kr_head SET serial=CASE WHEN serial=? AND EXISTS (SELECT 1 FROM kr_sessions WHERE digest=? AND uid=? AND expiry>?) THEN serial+1 ELSE -1 END WHERE id=1`,state.serial,credential.token,credential.uid,now()):
 Q(db,'UPDATE kr_head SET serial=CASE WHEN serial=? THEN serial+1 ELSE -1 END WHERE id=1',state.serial)
}
async function transact(db,auth,apply){
 for(let attempt=0;attempt<5;attempt++){
  const state=await loadWorkspace(db)
  if(auth)must(Core.user(state.work,auth.uid)?.active,sessionError,401)
  const extra=[]
  const value=await apply(state.work,extra,state.serial)
  const statements=[guard(db,state,auth)]
  const next=segments(state.work)
  next.forEach((s,n)=>{
   if(s!==state.parts[n])statements.push(Q(db,'INSERT OR REPLACE INTO kr_parts(n,data) VALUES(?,?)',n,s))
  })
  if(state.parts.length>next.length)statements.push(Q(db,'DELETE FROM kr_parts WHERE n>=?',next.length))
  try{
   await db.batch([...statements,...extra])
   return value
  }catch(e){
   if(/kr_accounts\.login/i.test(e.message))fail('このIDはすでに使用されています。',409)
   if(auth&&!(await ticket(db,auth.token)))fail(sessionError,401)
   const head=await first(db,'SELECT serial FROM kr_head WHERE id=1')
   if(head?.serial===state.serial)throw e
   // Back off only on a genuine write conflict. Avoid retrying a large team burst in lockstep.
   if(attempt<4)await new Promise(resolve=>setTimeout(resolve,Math.ceil((1+Math.random())*12*(2**attempt))))
  }
 }
 fail('ほかの人の変更が続いています。少し待ってから再度操作してください。',409)
}
async function snapshot(db,uid,after){
 let {work,serial}=await loadWorkspace(db)
 must(Core.user(work,uid)?.active,sessionError,401)
 if(Core.needsTick(work)){
   await transact(db,null,latest=>Core.generateDue(latest))
   const refreshed=await loadWorkspace(db)
   work=refreshed.work
   serial=refreshed.serial
 }
 const u=Core.user(work,uid)
 must(u?.active,sessionError,401)
 after?.(work,serial)
 const view=Core.snapshot(work,uid)
 if(u.role==='admin'){
   const [accounts,invites]=await db.batch([
     Q(db,`SELECT a.id,a.login,a.last_login,k.expiry AS resetUntil FROM kr_accounts a
       LEFT JOIN kr_account_keys k ON k.uid=a.id AND k.kind='reset' AND k.expiry>?`,now()),
     Q(db,`SELECT ref,department AS dept,employee AS name,role,expiry,issuer,login IS NOT NULL AS legacy
       FROM kr_invitations WHERE expiry>? ORDER BY expiry DESC`,now())
   ])
   const lookup=new Map(accounts.results.map(row=>[row.id,row]))
   for(const u of view.users){
     const row=lookup.get(u.id)
     u.login=row?.login
     u.lastLogin=row?.last_login||0
     u.resetUntil=row?.resetUntil||0
   }
   view.login=lookup.get(uid)?.login
   view.invites=invites.results.map(i=>({...i,legacy:!!i.legacy}))
 }else view.login=(await first(db,'SELECT login FROM kr_accounts WHERE id=?',uid))?.login
 return view
}
function audit(db,extra,kind,actor,target=actor){
 extra.push(Q(db,'INSERT INTO kr_account_history(kind,actor,target,at) VALUES(?,?,?,?)',kind,actor,target,now()))
}
async function issueBackup(db,extra,uid){
 // 128 random bits. Only this response returns the human-readable code.
 const code=Core.id()
 const digest=await hash('backup:'+code)
 extra.push(Q(db,`INSERT OR REPLACE INTO kr_account_keys(uid,kind,digest,issued_by,issued,expiry)
   VALUES(?,'backup',?,?,?,NULL)`,uid,digest,uid,now()))
 return code.match(/.{4}/g).join('-')
}
function validLogin(login){return /^[a-z0-9._-]{3,48}$/.test(login)}
async function credentials(env,a){
 const login=loginName(a.login),name=Core.clean(a.name),dept=Core.clean(a.dept)
 must(validLogin(login),'ログインIDは半角英数字と . _ - の3〜48文字です。')
 must(name,'氏名を入力してください。')
 newPassword(a.password)
 const salt=Core.id()
 const proof=await passwordProof(env,a.password,salt)
 return {login,name,dept,salt,proof}
}
function insertMember(db,work,extra,f,role){
 const u=Core.member(f.name,role,f.dept)
 work.users.push(u)
 extra.push(Q(db,'INSERT INTO kr_accounts(id,login,salt,proof) VALUES(?,?,?,?)',u.id,f.login,f.salt,f.proof))
 return u.id
}
async function join(req,env,a,auth){
 const db=env.DB
 must(!auth,'参加するには、現在のアカウントからログアウトしてください。',403)
 await limit(env,req,'registration','',60)
 const code=Core.clean(a.code)
 const digest=await hash(code)
 const head=await first(db,'SELECT serial FROM kr_head WHERE id=1')
 const isFirst=!head
 const invalid='登録コードまたは招待リンクが無効か、期限が切れています。'
 must(code&&env.KANRI_FIRST_HASH,invalid,403)
 const findInvite=async()=>{
   const row=await first(db,'SELECT * FROM kr_invitations WHERE digest=? AND expiry>?',digest,now())
   must(row,invalid,403)
   // Old ID-bound links must never turn into invitations for an arbitrary ID.
   must(row.login===null,'この招待は旧形式です。管理者に招待リンクの再発行を依頼してください。',403)
   return row
 }
 const row=isFirst?null:await findInvite()
 if(isFirst)must(await sameProof(digest,env.KANRI_FIRST_HASH),invalid,403)
 const f=await credentials(env,{...a,name:row?.employee||a.name,dept:row?row.department:a.dept})
 const member=await transact(db,null,async(work,extra,serial)=>{
   if(isFirst)must(!serial&&!work.users.length,invalid,403)
   else{
     const current=await findInvite()
     must(!current.issuer||Core.user(work,current.issuer)?.active,invalid,403)
     extra.push(Q(db,'DELETE FROM kr_invitations WHERE digest=?',digest))
   }
   // Only a completed registration claims a login. A duplicate must leave the invite usable.
   must(!await first(db,'SELECT 1 FROM kr_accounts WHERE login=?',f.login),'このログインIDは使用中です。別のIDを入力してください。',409)
   const uid=insertMember(db,work,extra,f,isFirst||row?.role==='admin'?'admin':'member')
   const backup=await issueBackup(db,extra,uid)
   audit(db,extra,'join',uid)
   return {uid,backup}
 })
 return login(env,member.uid,auth,f.proof,member.backup)
}
async function staging(db,env,req,auth){
 let name=''
 try{name=decodeURIComponent(req.headers.get('x-file-name')||'').replace(/[\x00-\x1f\\/]/g,'_').trim()}catch{}
 must(name,'ファイル名を確認してください。')
 const mime=(req.headers.get('content-type')||'application/octet-stream').toLowerCase().split(';')[0]
 const id=Core.id()
 const obj=await env.BUCKET.put('file/'+id,req.body||new Uint8Array(0))
 must(obj,'添付を保存できませんでした。',503)
 try{
  must(await ticket(db,auth.token),sessionError,401)
  await Q(db,'INSERT INTO kr_uploads(id,uid,name,mime,bytes,created) VALUES(?,?,?,?,?,?)',id,auth.uid,name,mime,obj.size,now()).run()
 }catch(e){
  await env.BUCKET.delete('file/'+id)
  throw e
 }
 return json({id})
}
async function cleanup(env){
 const db=env.DB
 const old=(await Q(db,'SELECT id FROM kr_uploads WHERE item IS NULL AND created<? LIMIT 20',now()-24*hours).all()).results
 for(const {id} of old){
  const orphan=await first(db,'DELETE FROM kr_uploads WHERE id=? AND item IS NULL RETURNING id',id)
  if(orphan)await env.BUCKET.delete('file/'+id)
 }
}
async function download(db,env,auth,id){
 const missing='添付ファイルが見つかりません。'
 const f=await first(db,'SELECT * FROM kr_uploads WHERE id=? AND item IS NOT NULL',id)
 must(f,missing,404)
 const {work}=await loadWorkspace(db)
 const task=Core.get(work,f.item),viewer=Core.user(work,auth.uid)
 must(task&&Core.canRead(work,task,viewer)&&task.timeline.some(e=>e.files.some(file=>file.id===id)),missing,404)
 const obj=await env.BUCKET.get('file/'+id)
 must(obj,missing,404)
 const inline=['image/png','image/jpeg','image/gif','image/webp','image/avif'].includes(f.mime)
 const safe=encodeURIComponent(f.name).replace(/['()]/g,c=>'%'+c.charCodeAt(0).toString(16))
 return result(obj.body,inline?f.mime:'application/octet-stream',200,{
   'Content-Disposition':(inline?'inline':'attachment')+"; filename*=UTF-8''"+safe,
   'Content-Security-Policy':"default-src 'none'; sandbox"
 })
}
async function attachable(db,uid,ids){
 const chosen=Core.unique(ids)
 if(!chosen.length)return []
 const list=[]
 // One statement per batch chunk. Authorize the file owner again on every transaction retry.
 for(let i=0;i<chosen.length;i+=80){
   const chunk=chosen.slice(i,i+80)
   const rows=(await Q(db,'SELECT id,name,mime,bytes FROM kr_uploads WHERE uid=? AND item IS NULL AND created>? AND id IN ('+chunk.map(()=>'?').join(',')+')',uid,now()-24*hours,...chunk).all()).results
   const lookup=new Map(rows.map(f=>[f.id,f]))
   for(const id of chunk){
    const row=lookup.get(id)
    must(row,'添付ファイルを選び直してください。',403)
    list.push({id,name:row.name,size:row.bytes,type:row.mime})
   }
 }
 return list
}
async function mutate(env,auth,a,after){
 const db=env.DB,uid=auth.uid
 const value=await transact(db,auth,async(work,extra)=>{
   const files=await attachable(db,uid,a.fileIds)
   if(files.length)must(['create','edit','submit','report','comment','return'].includes(a.op),'ここには添付できません。')
   let value
   try{value=Core.apply(work,uid,a,files)}
   catch(e){if(e.constructor===Error)fail(e.message);throw e}
   for(let i=0;i<files.length;i+=80){
     const chunk=files.slice(i,i+80)
     extra.push(Q(db,'UPDATE kr_uploads SET item=? WHERE uid=? AND item IS NULL AND id IN ('+chunk.map(()=>'?').join(',')+')',value.id,uid,...chunk.map(f=>f.id)))
   }
   return value
 })
 return json({result:value,view:await snapshot(db,uid,after)})
}
const adminOnly=(work,auth)=>must(Core.user(work,auth.uid)?.role==='admin','管理者だけが操作できます。',403)
async function verifyCurrent(req,env,auth,password){
 await limit(env,req,'password',auth.uid,10)
 const row=await first(env.DB,'SELECT salt,proof FROM kr_accounts WHERE id=? AND active=1',auth.uid)
 must(row&&typeof password==='string'&&password.length<=512&&await sameProof(row.proof,await passwordProof(env,password,row.salt)),'現在のパスワードが違います。',403)
 // A password change on the same session between reauthentication and commit also invalidates this check.
 return async()=>{
   const live=await first(env.DB,'SELECT proof FROM kr_accounts WHERE id=? AND active=1',auth.uid)
   must(live?.proof===row.proof,sessionError,401)
 }
}
async function team(req,env,auth,a){
 const db=env.DB
 adminOnly((await loadWorkspace(db)).work,auth)
 if(a.op==='batchInvite'||a.op==='reinvite')return batchTeam(req,env,auth,a)
 if(a.op==='invite'||a.op==='addUser'){
   const named=a.op==='addUser'
   must(a.login==null||a.login==='','ログインIDは招待を受けた本人が参加時に設定します。画面を更新して再度お試しください。')
   must(a.password==null||a.password==='','パスワードは招待を受けた本人が設定します。')
   const employee=named?Core.clean(a.name):null
   const role=named&&a.role==='admin'?'admin':'member'
   if(named)must(employee,'招待する方の氏名を入力してください。')
   const confirm=role==='admin'?await verifyCurrent(req,env,auth,a.current):null
   const code=random(),digest=await hash(code),ref=Core.id(),expiry=now()+48*hours
   await transact(db,auth,async(work,extra)=>{
     adminOnly(work,auth)
     if(confirm)await confirm()
     extra.push(Q(db,'DELETE FROM kr_invitations WHERE expiry<=?',now()))
     extra.push(Q(db,`INSERT INTO kr_invitations(digest,department,expiry,ref,issuer,employee,role)
       VALUES(?,?,?,?,?,?,?)`,digest,Core.clean(a.dept),expiry,ref,auth.uid,employee,role))
     audit(db,extra,role==='admin'?'adminInvite':'invite',auth.uid,'')
   })
   return json({invite:code,expiry,view:await snapshot(db,auth.uid)})
 }
 if(a.op==='reset'){
   const confirm=await verifyCurrent(req,env,auth,a.current)
   const code=random(),digest=await hash('reset:'+code),expiry=now()+hours/2
   await transact(db,auth,async(work,extra)=>{
     adminOnly(work,auth)
     const member=Core.user(work,a.id)
     must(member?.active&&member.role==='member'&&member.id!==auth.uid,'利用中の一般社員だけに発行できます。',403)
     await confirm()
     extra.push(Q(db,`INSERT OR REPLACE INTO kr_account_keys(uid,kind,digest,issued_by,issued,expiry)
       VALUES(?,'reset',?,?,?,?)`,member.id,digest,auth.uid,now(),expiry))
     audit(db,extra,'resetIssued',auth.uid,member.id)
   })
   return json({reset:code,expiry,view:await snapshot(db,auth.uid)})
 }
 await transact(db,auth,(work,extra)=>{
   adminOnly(work,auth)
   if(a.op==='cancelInvite'){
     must(typeof a.ref==='string'&&/^[a-f0-9]{32}$/.test(a.ref),'招待を選択してください。')
     extra.push(Q(db,'DELETE FROM kr_invitations WHERE ref=?',a.ref))
     audit(db,extra,'cancelInvite',auth.uid,'')
     return
   }
   const member=Core.user(work,a.id)
   must(member&&auth.uid!==a.id,'対象のアカウントを確認してください。')
   if(a.op==='cancelReset'){
     extra.push(Q(db,"DELETE FROM kr_account_keys WHERE uid=? AND kind='reset'",a.id))
     audit(db,extra,'resetRevoked',auth.uid,a.id)
   }else if(a.op==='enabled'){
     must(typeof a.active==='boolean','利用状態を指定してください。')
     member.active=a.active
     extra.push(Q(db,'UPDATE kr_accounts SET active=? WHERE id=?',member.active?1:0,member.id))
     if(!member.active){
       extra.push(Q(db,'DELETE FROM kr_sessions WHERE uid=?',member.id))
       extra.push(Q(db,"DELETE FROM kr_account_keys WHERE (uid=? OR issued_by=?) AND kind='reset'",member.id,member.id))
       extra.push(Q(db,'DELETE FROM kr_invitations WHERE issuer=?',member.id))
     }
     audit(db,extra,member.active?'activated':'suspended',auth.uid,member.id)
   }else fail('この操作は利用できません。')
 })
 return json(await snapshot(db,auth.uid))
}
async function passwd(req,env,auth,a,backupOnly=false){
 const db=env.DB
 const confirm=await verifyCurrent(req,env,auth,a.current)
 if(!backupOnly){
   newPassword(a.password)
   must(a.current!==a.password,'現在と異なるパスワードを入力してください。')
 }
 const salt=Core.id(),proof=backupOnly?null:await passwordProof(env,a.password,salt)
 const newBackup=await transact(db,auth,async(work,extra)=>{
   await confirm()
   if(!backupOnly){
     extra.push(Q(db,'UPDATE kr_accounts SET salt=?,proof=? WHERE id=?',salt,proof,auth.uid))
     extra.push(Q(db,'DELETE FROM kr_sessions WHERE uid=? AND digest<>?',auth.uid,auth.token))
   }
   extra.push(Q(db,"DELETE FROM kr_account_keys WHERE kind='reset' AND uid=?",auth.uid))
   audit(db,extra,backupOnly?'backup':'changePassword',auth.uid)
   return issueBackup(db,extra,auth.uid)
 })
 return json({ok:true,newBackup})
}
async function recover(req,env,a){
 const db=env.DB,login=loginName(a.login)
 await limit(env,req,'recovery','',40)
 await limit(env,req,'recovery-id',login,10)
 const kind=a.kind==='reset'?'reset':'backup'
 const code=kind==='reset'?Core.clean(a.code):Core.clean(a.code).replace(/[-\s]/g,'').toLowerCase()
 const invalid='ログインID、復旧コードまたは再設定リンクを確認してください。使用済みや期限切れの場合は再発行が必要です。'
 must(validLogin(login)&&(kind==='reset'?/^[0-9a-f]{64}$/:/^[0-9a-f]{32}$/).test(code),invalid,403)
 newPassword(a.password)
 const digest=await hash(kind+':'+code)
 const find=()=>first(db,`SELECT k.uid,k.issued_by,k.expiry FROM kr_account_keys k
   JOIN kr_accounts a ON k.uid=a.id WHERE k.digest=? AND k.kind=? AND a.login=? AND a.active=1
   AND (k.expiry IS NULL OR k.expiry>?)`,digest,kind,login,now())
 const holder=await find()
 must(holder,invalid,403)
 const salt=Core.id(),proof=await passwordProof(env,a.password,salt)
 // Every change of a ticket or account uses the same serialized D1 batch as a redemption.
 const newBackup=await transact(db,null,async(work,extra)=>{
   const row=await find(),uid=holder.uid,u=Core.user(work,uid)
   must(row?.uid===uid&&u?.active,invalid,403)
   const issuer=Core.user(work,row.issued_by)
   if(kind==='reset')must(row.expiry&&issuer?.active&&issuer.role==='admin'&&u.role==='member',invalid,403)
   extra.push(Q(db,'UPDATE kr_accounts SET salt=?,proof=? WHERE id=? AND active=1',salt,proof,uid))
   extra.push(Q(db,'DELETE FROM kr_sessions WHERE uid=?',uid))
   extra.push(Q(db,'DELETE FROM kr_account_keys WHERE uid=?',uid))
   audit(db,extra,kind==='reset'?'resetUsed':'backupUsed',uid)
   return issueBackup(db,extra,uid)
 })
 // The user signs in again with the new password. No session is issued for a recovery link.
 return json({ok:true,newBackup})
}
async function accountHistory(db,auth){
 const {work}=await loadWorkspace(db)
 const u=Core.user(work,auth.uid)
 must(u?.active,sessionError,401)
 const rows=await (u.role==='admin'
   ? Q(db,'SELECT kind,actor,target,at FROM kr_account_history ORDER BY id DESC LIMIT 100')
   : Q(db,'SELECT kind,actor,target,at FROM kr_account_history WHERE target=? ORDER BY id DESC LIMIT 50',u.id)
 ).all()
 return json({history:rows.results})
}
// Stream a change hint, never a global sequence number or another user's data.
function events(db,auth,req,after){
 let stopped=false,wake,timer
 const halt=()=>{stopped=true;clearTimeout(timer);wake?.()}
 req.signal?.addEventListener('abort',halt,{once:true})
 const body=new ReadableStream({
  async start(controller){
    const send=s=>{if(!stopped)controller.enqueue(encode(s))}
    try{
     send('retry: 1500\n\n')
     let seen='',previous=req.headers.get('last-event-id')||''
     for(let n=0;n<18&&!stopped;n++){
       const current=await ticket(db,auth.token)
       if(!current){send('event: logout\ndata: expired\n\n');break}
       const serial=current.serial+'-'+Math.floor(now()/15000)
       if(seen!==serial){
         const next=await hash(JSON.stringify(await snapshot(db,auth.uid,after)))
         if(next!==previous){send('id: '+next+'\ndata: update\n\n');previous=next}
         seen=serial
       }
       send('event: pulse\ndata: ok\n\n')
       if(n<17)await new Promise(resolve=>{wake=resolve;timer=setTimeout(resolve,2000)})
     }
    }catch{send('event: reconnect\ndata: refresh\n\n')}
    finally{
      req.signal?.removeEventListener('abort',halt)
      if(!stopped)controller.close()
    }
  },
  cancel:halt
 })
 return result(body,'text/event-stream; charset=utf-8',200,{'X-Accel-Buffering':'no'})
}
async function serve(req,env,ctx){
 const uri=new URL(req.url),path=uri.pathname,post=req.method==='POST',db=env.DB
 must(post||['GET','HEAD'].includes(req.method),'対応していないリクエストです。',405)
 if(!post&&path==='/example')return new Response(null,{status:303,headers:{...safeHeaders,Location:'/'}})
 if(!post&&Object.hasOwn(assets,path)){
  if(path.endsWith('.png'))return result(req.method==='HEAD'?null:Uint8Array.from(atob(assets[path]),c=>c.charCodeAt(0)),'image/png')
  const mime=path.endsWith('.webmanifest')?'application/manifest+json':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.svg')?'image/svg+xml':'text/html'
  return result(req.method==='HEAD'?null:assets[path],mime+'; charset=utf-8')
 }
 if(path==='/robots.txt')return result('User-agent: *\nDisallow: /\n','text/plain; charset=utf-8')
 must(path.startsWith('/api/'),'ページがありません。',404)
 if(post){
   const origin=req.headers.get('origin')
   const site=req.headers.get('sec-fetch-site')
   must(req.headers.get('x-kanri')==='1'&&(!site||site==='same-origin')&&(!origin||origin===uri.origin||origin===env.KANRI_ORIGIN),'同じサイトから操作してください。',403)
 }
 const after=(work,serial)=>ctx?.waitUntil?.(flushPush(env,work,serial).catch(()=>{}))
 const auth=await session(req,db)
 const requestedBy=req.headers.get('x-kanri-user')
 if(post&&requestedBy&&auth?.uid!==requestedBy)fail('別の画面でログイン状態が変わりました。画面を更新してください。',401)
 if(!post&&path==='/api/view'){
   if(!auth)return json({auth:false,setup:!(await first(db,'SELECT 1 AS ready FROM kr_head WHERE id=1'))})
   return json(await snapshot(db,auth.uid,after))
 }
 if(post&&path==='/api/file'){
   must(auth,sessionError,401)
   const response=await staging(db,env,req,auth)
   ctx.waitUntil(cleanup(env).catch(()=>{}))
   return response
 }
 let a={}
 if(post){
  must((req.headers.get('content-type')||'').split(';')[0]==='application/json','本文形式を確認してください。',415)
  try{a=await req.json()}catch{fail('入力内容を確認してください。')}
  must(a&&typeof a==='object'&&!Array.isArray(a),'入力内容を確認してください。')
 }
 if(post&&path==='/api/login'){
   const name=loginName(a.login)
   await limit(env,req,'signin','',60)
   await limit(env,req,'signin-id',name,14)
   must(typeof a.password==='string'&&a.password.length<=512,'IDまたはパスワードをご確認ください。',401)
   const row=await first(db,'SELECT * FROM kr_accounts WHERE login=?',name)
   const proof=await passwordProof(env,a.password,row?.salt||Core.id())
   const matched=await sameProof(row?.proof||random(),proof)
   must(row?.active&&matched&&await first(db,'SELECT id FROM kr_accounts WHERE id=? AND proof=? AND active=1',row.id,proof),'IDまたはパスワードをご確認ください。',401)
   return login(env,row.id,auth,proof)
 }
 if(post&&path==='/api/join')return join(req,env,a,auth)
 if(post&&path==='/api/recover')return recover(req,env,a)
 if(post&&path==='/api/logout'){
   if(auth)await Q(db,'DELETE FROM kr_sessions WHERE digest=?',auth.token).run()
   return json({ok:true},200,{'Set-Cookie':cookie('',0)})
 }
 must(auth,sessionError,401)
 if(!post&&path==='/api/events')return events(db,auth,req,after)
 if(!post&&/^\/api\/file\/[0-9a-f]{32}$/.test(path))return download(db,env,auth,path.split('/').at(-1))
 if(post&&path==='/api/push')return pushApi(req,env,auth,a)
 if(post&&path==='/api/mutate')return mutate(env,auth,a,after)
 if(post&&path==='/api/password')return passwd(req,env,auth,a)
 if(post&&path==='/api/team')return team(req,env,auth,a)
 if(post&&path==='/api/backup')return passwd(req,env,auth,a,true)
 if(!post&&path==='/api/account-history')return accountHistory(db,auth)
 fail('この操作は利用できません。',404)
}
export default {
 async fetch(request,env,ctx){
  try{return await serve(request,env,ctx)}
  catch(e){
    if(e.kind==='app')return json({error:e.message},e.status)
    console.error('Workspace operation failed',e.name,/D1/.test(e.message)?'database':/R2/.test(e.message)?'storage':'application')
    return json({error:'処理を完了できませんでした。再読み込みしてからやり直してください。'},503)
  }
 }
}
