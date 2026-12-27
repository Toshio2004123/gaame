// RFC 8292 VAPID authorization. The endpoint is a capability; never send it to any
// other browser or use it for a redirect. Push requests carry no content at all.
function validPushEndpoint(input){
 if(typeof input!=='string'||input.length>4096||!/^[\x21-\x7E]+$/.test(input))return false
 let u
 try{u=new URL(input)}catch{return false}
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port||u.href!==input)return false
 const host=u.hostname
 if(/^wns[0-9]+-[a-z0-9-]+\.notify\.windows\.com$/.test(host)){
   return u.pathname==='/w/'&&/^\?token=(?:[A-Za-z0-9_+=.-]|%[0-9A-Fa-f]{2}){16,}$/.test(u.search)
 }
 if(u.search||u.href!==u.origin+u.pathname)return false
 if(host==='fcm.googleapis.com')return /^\/(?:fcm\/send|wp)\/[A-Za-z0-9:_=-]{16,}$/.test(u.pathname)
 if(host==='updates.push.services.mozilla.com')return /^\/wpush\/v[12]\/[A-Za-z0-9_=-]{16,}$/.test(u.pathname)
 if(host==='web.push.apple.com')return /^\/[A-Za-z0-9_=-]{16,}$/.test(u.pathname)
 return false
}
function pushB64(bytes){
 return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
async function pushPublicKey(db){
 const sql='SELECT public_key FROM kr_push_keys WHERE id=1'
 const present=await first(db,sql)
 if(present)return present.public_key
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
 const publicKey=pushB64(await crypto.subtle.exportKey('raw',keys.publicKey))
 const jwk=await crypto.subtle.exportKey('jwk',keys.privateKey)
 await Q(db,'INSERT OR IGNORE INTO kr_push_keys(id,public_key,signing_key) VALUES(1,?,?)',publicKey,JSON.stringify(jwk)).run()
 // Concurrent activations always receive the same application server key.
 return (await first(db,sql)).public_key
}
async function pushSigner({DB:db,KANRI_ORIGIN}){
 const stored=await first(db,'SELECT public_key,signing_key FROM kr_push_keys WHERE id=1')
 const key=await crypto.subtle.importKey('jwk',JSON.parse(stored.signing_key),{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
 const signed=new Map()
 return async audience=>{
   if(signed.has(audience))return signed.get(audience)
   const claims={aud:audience,exp:Math.floor(now()/1000)+3600,sub:KANRI_ORIGIN||'https://localhost'}
   const jwt=pushB64(encode(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+pushB64(encode(JSON.stringify(claims)))
   const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,encode(jwt))
   const header='vapid t='+jwt+'.'+pushB64(signature)+', k='+stored.public_key
   signed.set(audience,header)
   return header
 }
}
async function postPush(endpoint,sign){
 if(!validPushEndpoint(endpoint))return {dead:true}
 try{
   const response=await fetch(endpoint,{
     method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
     headers:{Authorization:await sign(new URL(endpoint).origin),TTL:'90',Urgency:'normal',Topic:'kanrikun-bell'},
     body:new Uint8Array(0)
   })
   if(response.body)await response.body.cancel().catch(()=>{})
   if(response.ok)return {ok:true}
   if([404,410].includes(response.status))return {dead:true}
   const seconds=Number(response.headers.get('Retry-After'))||60
   return {retry:Math.max(30,Math.min(3600,seconds))*1000}
 }catch{return {retry:60000}}
}
const activePushSQL=`SELECT d.*,s.expiry FROM kr_push_devices d
 JOIN kr_sessions s ON d.session_id=s.digest AND s.uid=d.uid
 JOIN kr_accounts a ON a.id=d.uid AND a.active=1 AND d.credential=a.salt
 WHERE s.expiry>?`
// A burst of simultaneous SSE refreshes can reuse one scan per isolate and
// revision. This is only an optimization; SQL leases also cover other isolates.
const pushScans=new WeakMap()
async function pushApi(req,env,auth,a){
 const db=env.DB
 must(auth?.token&&req.method==='POST',sessionError,401)
 await limit(env,req,'device-push',auth.uid,36)
 if(a.op==='off'){
   await Q(db,'DELETE FROM kr_push_devices WHERE session_id=? AND uid=?',auth.token,auth.uid).run()
   pushScans.delete(db.source||db)
   return json({enabled:false})
 }
 if(a.op==='key')return json({key:await pushPublicKey(db)})
 if(a.op==='on'){
   must(validPushEndpoint(a.endpoint),'このブラウザの通知先にはまだ対応していません。')
   const key=await first(db,'SELECT public_key FROM kr_push_keys WHERE id=1')
   must(key&&a.key===key.public_key,'画面を開き直して、通知を設定してください。',409)
   // No site-wide preference or login data is changed. A single session has
   // one endpoint; a live endpoint cannot be stolen from another session.
   const row=await first(db,`INSERT INTO kr_push_devices(session_id,uid,credential,endpoint,cursor_at,cursor_ids,nonce)
     SELECT s.digest,s.uid,a.salt,?,?,'[]',? FROM kr_sessions s JOIN kr_accounts a ON a.id=s.uid
     WHERE s.digest=? AND s.uid=? AND s.expiry>? AND a.active=1 AND NOT EXISTS
       (SELECT 1 FROM kr_push_devices d WHERE d.endpoint=? AND d.session_id<>s.digest)
     ON CONFLICT(session_id) DO UPDATE SET endpoint=excluded.endpoint,credential=excluded.credential,
     cursor_at=excluded.cursor_at,cursor_ids='[]',nonce=excluded.nonce,retry_at=0,last_error=0 RETURNING uid`,
     a.endpoint,now(),Core.id(),auth.token,auth.uid,now(),a.endpoint)
   must(row,'通知の登録状態が変わりました。ログインし直して再度お試しください。',409)
   pushScans.delete(db.source||db)
   return json({enabled:true})
 }
 must(a.op==='status'||a.op==='test','通知の操作を確認してください。')
 const row=await first(db,activePushSQL+' AND d.session_id=? AND d.uid=?',now(),auth.token,auth.uid)
 const enabled=!!(row&&row.endpoint===a.endpoint)
 if(a.op==='status')return json({enabled,registered:!!row,until:enabled?row.expiry:0,problem:enabled&&!!row.last_error})
 must(enabled,'この端末の通知を先にオンにしてください。',403)
 await limit(env,req,'device-push-test',auth.uid,3)
 const sent=await postPush(row.endpoint,await pushSigner(env))
 if(sent.dead)await Q(db,'DELETE FROM kr_push_devices WHERE session_id=? AND nonce=?',row.session_id,row.nonce).run()
 must(sent.ok,sent.dead?'通知の登録が失効しました。再度オンにしてください。':'通知サービスに接続できません。時間をおいて再度お試しください。',503)
 return json({ok:true})
}
// Each cursor belongs to exactly one authenticated device. A digest change
// revokes the row via the session FK; a password change also rotates the salt.
function pushAdvance(row,notifications,at){
 const sent=new Set(JSON.parse(row.cursor_ids))
 let time=row.cursor_at,changed=false
 for(const n of notifications){
   if(n.read||n.uid!==row.uid||n.at>at||n.at<time)continue
   if(n.at>time){time=n.at;sent.clear()}
   if(!sent.has(n.id)){sent.add(n.id);changed=true}
 }
 return changed?{time,ids:JSON.stringify([...sent])}:null
}
async function flushPush(env,work,serial){
 const db=env.DB,at=now()
 const prior=pushScans.get(db.source||db)
 if(work&&serial&&prior?.serial===serial&&prior.until>at)return
 const scan={serial,until:at+5000}
 if(work&&serial)pushScans.set(db.source||db,scan)
 const rows=(await Q(db,activePushSQL+' AND d.retry_at<=? ORDER BY d.cursor_at',at,at).all()).results
 if(!rows.length)return
 if(!work||!serial)({work,serial}=await loadWorkspace(db))
 const cache=new Map(),pending=[]
 for(const row of rows){
   if(!Core.user(work,row.uid)?.active)continue
   if(!cache.has(row.uid))cache.set(row.uid,Core.snapshot(work,row.uid,at).notifications)
   const next=pushAdvance(row,cache.get(row.uid),at)
   if(next)pending.push({row,next,claim:Core.id()})
   // Keep each Worker invocation bounded. Unsent devices lead the next pass.
   if(pending.length>=16){scan.until=0;break}
 }
 if(!pending.length)return
 const sign=await pushSigner(env)
 for(let start=0;start<pending.length;start+=4){
   const group=pending.slice(start,start+4)
   const leases=await db.batch(group.map(({row,claim})=>Q(db,`UPDATE kr_push_devices SET nonce=?,retry_at=?
     WHERE session_id=? AND nonce=? AND retry_at<=? AND (SELECT serial FROM kr_head WHERE id=1)=?
     AND EXISTS (SELECT 1 FROM kr_sessions s JOIN kr_accounts a ON s.uid=a.id
       WHERE s.digest=? AND s.uid=? AND s.expiry>? AND a.active=1 AND a.salt=?)
     RETURNING session_id`,claim,now()+30000,row.session_id,row.nonce,at,serial,row.session_id,row.uid,now(),row.credential)))
   const updates=await Promise.all(group.map(async({row,next,claim},i)=>{
     if(!leases[i].results.length)return null
     const sent=await postPush(row.endpoint,sign)
     if(sent.dead)return Q(db,'DELETE FROM kr_push_devices WHERE session_id=? AND nonce=?',row.session_id,claim)
     if(sent.ok)return Q(db,`UPDATE kr_push_devices SET cursor_at=?,cursor_ids=?,retry_at=0,last_error=0
       WHERE session_id=? AND nonce=?`,next.time,next.ids,row.session_id,claim)
     return Q(db,'UPDATE kr_push_devices SET retry_at=?,last_error=1 WHERE session_id=? AND nonce=?',now()+sent.retry,row.session_id,claim)
   }))
   if(updates.some(Boolean))await db.batch(updates.filter(Boolean))
 }
}
