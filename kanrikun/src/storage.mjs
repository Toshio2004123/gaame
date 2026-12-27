// Decimal bytes. The budget includes temporary uploads and pending deletions.
// This keeps a safety margin below the storage and per-request allowances.
const maxUploadBytes=95000000
const maxWorkspaceBytes=9000000000
function attachmentBudget(env){
 const raw=env.KANRI_STORAGE_CAP_BYTES
 if(raw===undefined||raw===null||raw==='')return maxWorkspaceBytes
 const cap=Number(raw)
 must(Number.isSafeInteger(cap)&&cap>=0,'添付容量の設定を管理者にご確認ください。',503)
 return Math.min(cap,maxWorkspaceBytes)
}
async function storageSummary(db,env){
 const cap=attachmentBudget(env)
 const totals=await first(db,`SELECT used,files,
   (SELECT COALESCE(SUM(bytes),0) FROM kr_uploads WHERE item IS NULL) AS stagedBytes,
   (SELECT COUNT(*) FROM kr_uploads WHERE item IS NULL) AS stagedFiles
   FROM kr_storage_usage WHERE id=1`)
 must(totals,'添付容量を取得できませんでした。',503)
 const level=[100,90,80].find(n=>totals.used*100>=cap*n)||0
 return {...totals,cap,maxFile:maxUploadBytes,level}
}
function uploadLength(req){
 const declared=[req.headers.get('content-length'),req.headers.get('x-file-size')].filter(v=>v!==null)
 must(declared.length,'添付ファイルのサイズを取得できません。再度選択してください。',411)
 const size=Number(declared[0])
 must(Number.isSafeInteger(size)&&declared.every(v=>/^\d+$/.test(v)&&Number(v)===size),'添付ファイルのサイズを確認してください。')
 must(size<=maxUploadBytes,'添付は1ファイル95 MBまでです。分割してお試しください。',413)
 must(req.body||size===0,'添付ファイルの本文を確認してください。')
 return size
}
// R2 needs a known byte length. Validate the actual stream before anything
// outside the reservation can reach storage, including chunked requests.
async function writeUpload(bucket,key,body,size){
 if(!body)return bucket.put(key,new Uint8Array(0))
 const mismatch='添付サイズが一致しません。ファイルを選び直してください。'
 let count=0
 const bounded=typeof FixedLengthStream==='function'?new FixedLengthStream(size):new TransformStream({
   transform(chunk,out){
     count+=chunk.byteLength
     must(count<=size,mismatch)
     out.enqueue(chunk)
   },
   flush(){must(count===size,mismatch)}
 })
 const done=body.pipeTo(bounded.writable).then(()=>true,()=>false)
 try{
   const obj=await bucket.put(key,bounded.readable)
   must(obj,'添付を保存できませんでした。',503)
   must(obj.size===size&&await done,mismatch)
   return obj
 }finally{
   // An early R2 rejection must not leave the inbound request flowing.
   if(!bounded.readable.locked)await bounded.readable.cancel().catch(()=>{})
 }
}
// Retain the reservation until R2 confirms deletion. Retries (including
// overlapping cleanup runs) cannot refund the same reservation twice.
async function purgeUpload(env,id){
 const db=env.DB
 await env.BUCKET.delete('file/'+id)
 await db.batch([
   Q(db,`UPDATE kr_storage_usage SET
     used=used-(SELECT bytes FROM kr_uploads WHERE id=?),files=files-1
     WHERE id=1 AND EXISTS (SELECT 1 FROM kr_uploads WHERE id=? AND item IS NULL AND phase='deleting')`,id,id),
   Q(db,"DELETE FROM kr_uploads WHERE id=? AND item IS NULL AND phase='deleting'",id)
 ])
}
async function staging(db,env,req,auth){
 const size=uploadLength(req),cap=attachmentBudget(env)
 let name=''
 try{name=decodeURIComponent(req.headers.get('x-file-name')||'').replace(/[\x00-\x1f\\/]/g,'_').trim()}catch{}
 must(name,'ファイル名を確認してください。')
 const mime=(req.headers.get('content-type')||'application/octet-stream').toLowerCase().split(';')[0]
 const id=Core.id()
 // D1 serializes batches. Reserve the full size before attempting an R2 put.
 const [insert]=await db.batch([
   Q(db,`INSERT INTO kr_uploads(id,uid,name,mime,bytes,created,phase)
     SELECT ?,?,?,?,?,?,'writing' FROM kr_storage_usage WHERE id=1 AND used<=? AND ?>0
     RETURNING id`,id,auth.uid,name,mime,size,now(),cap-size,cap),
   Q(db,`UPDATE kr_storage_usage SET used=used+?,files=files+1
     WHERE id=1 AND EXISTS (SELECT 1 FROM kr_uploads WHERE id=? AND phase='writing')`,size,id)
 ])
 must(insert.results.length,'添付の保存容量が不足しています。管理者にご相談ください。',507)
 try{
   const obj=await writeUpload(env.BUCKET,'file/'+id,req.body,size)
   must(obj&&obj.size===size,'添付サイズが一致しません。',400)
   const saved=await first(db,`UPDATE kr_uploads SET phase='ready',created=?
     WHERE id=? AND phase='writing' AND item IS NULL
     AND EXISTS (SELECT 1 FROM kr_sessions s JOIN kr_accounts a ON a.id=s.uid
       WHERE s.digest=? AND s.uid=? AND s.expiry>? AND a.active=1)
     RETURNING id`,now(),id,auth.token,auth.uid,now())
   must(saved,sessionError,401)
   return json({id})
 }catch(err){
   // If the final database update committed but the reply failed, leave
   // ready files intact. Only writing reservations can be rolled back here.
   const row=await first(db,`UPDATE kr_uploads SET phase='deleting'
     WHERE id=? AND phase='writing' AND item IS NULL RETURNING id`,id)
   if(row)await purgeUpload(env,id).catch(()=>{})
   else if(!await first(db,'SELECT 1 AS live FROM kr_uploads WHERE id=?',id)){
     // An exceptionally slow put can finish after its old reservation was reaped.
     await env.BUCKET.delete('file/'+id).catch(()=>{})
   }
   throw err
 }
}
async function cleanup(env){
 const db=env.DB,cutoff=now()-24*hours
 // A mutation may have read a ready file right before its 24h expiry.
 // Advance the workspace serial in the same batch to force its recheck.
 const [,claim]=await db.batch([
   Q(db,`UPDATE kr_head SET serial=serial+1 WHERE id=1 AND EXISTS
     (SELECT 1 FROM kr_uploads WHERE item IS NULL AND phase='ready' AND created<=?)`,cutoff),
   Q(db,`UPDATE kr_uploads SET phase='deleting' WHERE id IN
     (SELECT id FROM kr_uploads WHERE item IS NULL AND (created<=? OR phase='deleting')
      ORDER BY created LIMIT 20) RETURNING id`,cutoff)
 ])
 let failed=false
 for(const {id} of claim.results){
   try{await purgeUpload(env,id)}catch{failed=true}
 }
 if(failed)fail('一時ファイルを削除できませんでした。次回に再試行します。',503)
}
