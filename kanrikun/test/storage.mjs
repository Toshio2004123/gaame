// Disposable SQLite and in-memory object storage only.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {Database,Bucket} from './adapter.mjs'

const read=file=>readFileSync('src/'+file,'utf8')
const sql=file=>readFileSync('drizzle/'+file+'.sql','utf8')
const code=['social.js','core.js','worker.mjs'].map(read).join('\n').split('export default')[0]+'\n'+read('storage.mjs')
let instant=Date.parse('2026-09-01T10:00:00Z')
const day=86400000
class Clock extends Date{static now(){return instant}}
const load=fixed=>new Function('module','Date','FixedLengthStream',code+'\nreturn {Core,staging,cleanup,storageSummary,attachable}')(undefined,Clock,fixed)
const {Core,staging,cleanup,storageSummary,attachable}=load(undefined)
const db=new Database()
const execute=(s,...args)=>db.db.prepare(s).run(...args)
const get=(s,...args)=>db.db.prepare(s).get(...args)
const bucket=new Bucket()
const env={DB:db,BUCKET:bucket,KANRI_STORAGE_CAP_BYTES:'100'}
const auth={uid:Core.id(),token:Core.id()}
const activate=()=>execute('INSERT INTO kr_sessions(digest,uid,expiry) VALUES(?,?,?)',auth.token,auth.uid,instant+12*3600000)
const summary=()=>storageSummary(db,env)
const request=(body,headers)=>new Request('https://local.invalid/api/file',{method:'POST',headers:{'x-file-name':encodeURIComponent('確認.png'),...headers},body,duplex:'half'})
const send=async(body,headers={'content-length':String(Buffer.byteLength(body))},method=staging,user=auth)=>(await (await method(db,env,request(body,headers),user)).json()).id
const status=s=>e=>e.status===s
const verify=async(expectedBytes,expectedFiles,stagedBytes=expectedBytes,stagedFiles=expectedFiles)=>{
 const r=await summary()
 assert.deepEqual([r.used,r.files,r.stagedBytes,r.stagedFiles],[expectedBytes,expectedFiles,stagedBytes,stagedFiles])
 const physical=get('SELECT COALESCE(SUM(bytes),0) AS used,COUNT(*) AS files FROM kr_uploads')
 assert.equal(physical.used,r.used)
 assert.equal(physical.files,r.files)
}

// Seed an existing installation before applying the migration.
const legacy=new DatabaseSync(':memory:')
legacy.exec(sql('0000_kanrikun'))
legacy.exec("INSERT INTO kr_uploads VALUES('a','u','private','a.txt','text/plain',350,0),('b','v',NULL,'b.txt','text/plain',50,0)")
legacy.exec(sql('0003_storage'))
assert.deepEqual({...legacy.prepare('SELECT used,files FROM kr_storage_usage').get()},{used:400,files:2})
assert.equal(legacy.prepare("SELECT COUNT(*) AS n FROM kr_uploads WHERE phase='ready'").get().n,2)
legacy.close()

execute('INSERT INTO kr_head(id,serial) VALUES(1,1)')
execute('INSERT INTO kr_accounts(id,login,salt,proof) VALUES(?,?,?,?)',auth.uid,'test',Core.id(),Core.id())
activate()
assert.deepEqual(await storageSummary(db,{}),{used:0,files:0,stagedBytes:0,stagedFiles:0,level:0,cap:9000000000,maxFile:95000000})
assert.equal((await storageSummary(db,{KANRI_STORAGE_CAP_BYTES:99000000000})).cap,9000000000)
await assert.rejects(storageSummary(db,{KANRI_STORAGE_CAP_BYTES:'broken'}),status(503))
await assert.rejects(send('data',{}),status(411))
await assert.rejects(send('data',{'content-length':'4','x-file-size':'3'}),status(400))
for(const value of ['','-1','1e5','10.1','3, 4'])await assert.rejects(send('data',{'content-length':value}),status(400))
await assert.rejects(send('a',{'content-length':'95000001'}),status(413))
await assert.rejects(send('a',{'content-length':'4'}),status(400))
await assert.rejects(send('data',{'x-file-size':'1'}),status(400))
await assert.rejects(send(new ReadableStream({start(c){c.enqueue(new Uint8Array(4));c.enqueue(new Uint8Array(3));c.close()}}),{'x-file-size':'6'}),status(400))
await verify(0,0)
assert.equal(bucket.items.size,0)

// Exercise the hosted streaming path with a bounded stand-in.
const fixedCalls=[]
class Fixed extends TransformStream{
 constructor(size){
   let left=size
   super({
    transform(chunk,c){left-=chunk.byteLength;assert.ok(left>=0);c.enqueue(chunk)},
    flush(){assert.equal(left,0)}
   })
   fixedCalls.push(size)
 }
}
const fixedStage=load(Fixed).staging
const committed=await send('画像',{'x-file-size':'6'},fixedStage)
assert.deepEqual(fixedCalls,[6])
await assert.rejects(send('larger',{'x-file-size':'5'},fixedStage))
execute("UPDATE kr_uploads SET item='private' WHERE id=?",committed)
await verify(6,1,0,0)
assert.equal((await bucket.get('file/'+committed)).body instanceof ReadableStream,true)

const put=bucket.put.bind(bucket)
const remove=bucket.delete.bind(bucket)
let complete,started
const release=new Promise(r=>complete=r),begin=new Promise(r=>started=r)
bucket.put=async(key,body)=>{
 assert.ok(body instanceof ReadableStream)
 started(key.slice(5))
 await release
 return put(key,body)
}
const pending=send('a'.repeat(74))
const pendingID=await begin
await verify(80,2,74,1)
assert.equal((await summary()).level,80)
await assert.rejects(attachable(db,auth.uid,[pendingID]),status(403))
assert.throws(()=>execute("UPDATE kr_uploads SET item='incorrect' WHERE id=?",pendingID))
await assert.rejects(send('b'.repeat(21)),status(507))
complete()
await pending
bucket.put=put
const middle=await send('b'.repeat(10))
assert.equal((await summary()).level,90)
assert.equal((await attachable(db,auth.uid,[middle]))[0].size,10)
await assert.rejects(attachable(db,'not-owner',[middle]),status(403))
const users=Array.from({length:10},(_,i)=>{
 const user={uid:Core.id(),token:Core.id()}
 execute('INSERT INTO kr_accounts(id,login,salt,proof) VALUES(?,?,?,?)',user.uid,'tester'+i,Core.id(),Core.id())
 execute('INSERT INTO kr_sessions(digest,uid,expiry) VALUES(?,?,?)',user.token,user.uid,instant+12*3600000)
 return user
})
const batch=await Promise.allSettled(users.map(u=>send('c'.repeat(10),undefined,staging,u)))
assert.equal(batch.filter(r=>r.status==='fulfilled').length,1)
assert.equal(batch.filter(r=>r.reason?.status===507).length,9)
assert.equal((await summary()).level,100)
assert.equal(bucket.items.size,4)
await verify(100,4,94,3)

instant+=day-1
await cleanup(env)
await verify(100,4,94,3)
instant++
const priorSerial=get('SELECT serial FROM kr_head').serial
await Promise.all([cleanup(env),cleanup(env)])
assert.ok(get('SELECT serial FROM kr_head').serial>priorSerial)
await verify(6,1,0,0)
assert.deepEqual([...bucket.items.keys()],['file/'+committed])
execute('DELETE FROM kr_sessions')
activate()

// A lost session during upload leaves no available attachment.
bucket.put=async(key,body)=>{
 const obj=await put(key,body)
 execute('DELETE FROM kr_sessions')
 return obj
}
await assert.rejects(send('x'),status(401))
await verify(6,1,0,0)
assert.equal(bucket.items.size,1)
activate()
bucket.put=async()=>{throw new Error('temporary storage failure')}
await assert.rejects(send('failed'),/temporary storage failure/)
await verify(6,1,0,0)
bucket.put=async(key,body)=>{await put(key,body);throw new Error('lost reply')}
bucket.delete=async()=>{throw new Error('delete unavailable')}
await assert.rejects(send('lost'),/lost reply/)
await verify(10,2,4,1)
assert.equal(get("SELECT COUNT(*) AS n FROM kr_uploads WHERE phase='deleting'").n,1)
await assert.rejects(send('z'.repeat(91)),status(507))
bucket.delete=remove
bucket.put=put
await cleanup(env)
await verify(6,1,0,0)
assert.deepEqual([...bucket.items.keys()],['file/'+committed])
// A long-stalled write finishing after its reservation was reclaimed must
// not resurrect an unrecorded object in the bucket.
let continuePut,putBegan
const gate=new Promise(r=>continuePut=r)
const writing=new Promise(r=>putBegan=r)
bucket.put=async(key,body)=>{
 putBegan()
 await gate
 return put(key,body)
}
const slow=send('slow')
await writing
instant+=day
await cleanup(env)
await verify(6,1,0,0)
continuePut()
await assert.rejects(slow,status(401))
assert.deepEqual([...bucket.items.keys()],['file/'+committed])
execute('DELETE FROM kr_sessions')
activate()

// A 95 MB stream is accepted without allocating a 95 MB ArrayBuffer.
env.KANRI_STORAGE_CAP_BYTES='9000000000'
const chunk=new Uint8Array(1000000)
let remaining=95
const stream=new ReadableStream({pull(out){
 if(remaining-- > 0)out.enqueue(chunk)
 else out.close()
}})
bucket.put=async(key,body)=>{
 const reader=body.getReader()
 let size=0
 for(;;){
   const {value,done}=await reader.read()
   if(done)break
   size+=value.byteLength
 }
 return {size}
}
await send(stream,{'content-length':'95000000'},fixedStage)
await verify(95000006,2,95000000,1)
instant+=day
await cleanup(env)
await verify(6,1,0,0)
bucket.put=put
console.log('Attachment checks OK. Existing storage, bounded streams, 10 concurrent requests, 80/90/100%, expiry, revocation and retry.')
