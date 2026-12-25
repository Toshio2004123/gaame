// Admin-only team operations. Neither source files nor plaintext invitation links are persisted.
const batchIdentity=(name,dept)=>JSON.stringify([name,dept].map(s=>Core.clean(s).normalize('NFKC').replace(/\s+/g,'').toLowerCase()))
async function batchTeam(req,env,auth,a){
 const db=env.DB
 const issuing=a.op==='batchInvite'
 const fields=issuing?['op','rows']:['op','ref','current']
 must(Object.keys(a).every(k=>fields.includes(k)),'招待時にログインIDやパスワードを指定することはできません。')
 await limit(env,req,issuing?'team-batch':'team-reinvite',auth.uid,40)
 if(!issuing){
   must(a.op==='reinvite'&&typeof a.ref==='string'&&/^[a-f0-9]{32}$/.test(a.ref),'登録待ちの招待を選択してください。')
   const lookup=()=>first(db,`SELECT department,employee,role FROM kr_invitations WHERE ref=? AND expiry>?`,a.ref,now())
   const message='この招待は登録済み、取り消し済み、または期限切れです。一覧を更新してください。'
   const prior=await lookup()
   must(prior,message,409)
   const confirm=prior.role==='admin'?await verifyCurrent(req,env,auth,a.current):null
   const invite=random(),digest=await hash(invite),ref=Core.id(),expiry=now()+48*hours
   await transact(db,auth,async(work,extra)=>{
     adminOnly(work,auth)
     const row=await lookup()
     must(row&&row.role===prior.role,message,409)
     if(confirm)await confirm()
     // The old ticket and reference disappear in the same batch that installs the new one.
     extra.push(Q(db,`UPDATE kr_invitations SET digest=?,ref=?,expiry=?,issuer=?,login=NULL WHERE ref=?`,digest,ref,expiry,auth.uid,a.ref))
     audit(db,extra,row.role==='admin'?'adminInvite':'invite',auth.uid,'')
   })
   return json({invite,expiry,ref,named:!!prior.employee,view:await snapshot(db,auth.uid)})
 }
 must(Array.isArray(a.rows)&&a.rows.length>0&&a.rows.length<=100,'1回の通信につき1〜100名を指定してください。')
 const rows=a.rows.map((row,index)=>{
   const invalid=`${index+1}件目の氏名と部署を確認してください。`
   must(row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).every(k=>k==='name'||k==='dept'),invalid)
   must(typeof row.name==='string'&&(row.dept===undefined||typeof row.dept==='string'),invalid)
   const name=Core.clean(row.name),dept=Core.clean(row.dept)
   must(name&&[name,dept].every(s=>s.length<=120&&!/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(s)&&!/^[=+@-]/.test(s.normalize('NFKC'))),invalid)
   return {name,dept,index}
 })
 const expiry=now()+48*hours
 const candidates=await Promise.all(rows.map(async row=>{
   const invite=random()
   return {...row,invite,digest:await hash(invite),ref:Core.id()}
 }))
 const issued=await transact(db,auth,async(work,extra)=>{
   adminOnly(work,auth)
   const pending=(await Q(db,'SELECT employee,department FROM kr_invitations WHERE employee IS NOT NULL AND expiry>?',now()).all()).results
   const known=new Set(work.users.map(u=>batchIdentity(u.name,u.dept)))
   for(const row of pending)known.add(batchIdentity(row.employee,row.department))
   const accepted=candidates.filter(row=>{
     const key=batchIdentity(row.name,row.dept)
     if(known.has(key))return false
     known.add(key)
     return true
   })
   extra.push(Q(db,'DELETE FROM kr_invitations WHERE expiry<=?',now()))
   // 12 x 6 bound values per statement, below the D1 statement parameter limit.
   for(let i=0;i<accepted.length;i+=12){
     const batch=accepted.slice(i,i+12)
     extra.push(Q(db,`INSERT INTO kr_invitations(digest,department,expiry,ref,issuer,employee,role) VALUES ${batch.map(()=>"(?,?,?,?,?,?,'member')").join(',')}`,
        ...batch.flatMap(row=>[row.digest,row.dept,expiry,row.ref,auth.uid,row.name])))
   }
   if(accepted.length)audit(db,extra,'invite',auth.uid,'')
   return accepted.map(({index,invite,ref})=>({index,invite,ref,expiry}))
 })
 return json({issued,view:await snapshot(db,auth.uid)})
}
