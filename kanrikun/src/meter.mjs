// App-level counters only. The hosting provider's account-wide figures are authoritative.
// One aggregate per request or scheduled job. No IPs, filenames, tokens or user IDs.
const utcDay=()=>Math.floor(now()/86400000)
const usageLimits={requests:100000,readRows:5000000,writtenRows:100000,dbBytes:500000000}
function measuredEnv(env,ctx,cron=false){
 const source=env.DB,day=utcDay()
 let verified=cron,reads=0,writes=0,size=0,closed=false,heartbeat=0
 const observe=result=>{
   const m=result?.meta
   if(m){
     reads+=Number(m.rows_read)||0
     writes+=Number(m.rows_written)||0
     if(m.size_after)size=Number(m.size_after)
   }
   return result
 }
 function statement(raw){
   return {raw,bind:(...args)=>statement(raw.bind(...args)),
    async all(){return observe(await raw.all())},
    async first(){return observe(await raw.all()).results[0]??null},
    async run(){return observe(await raw.run())}}
 }
 const db={source,prepare:sql=>statement(source.prepare(sql)),
  async batch(rows){return (await source.batch(rows.map(s=>s.raw))).map(observe)}}
 const tasks=[]
 const wrap={waitUntil(promise){tasks.push(Promise.resolve(promise))}}
 async function finish(){
   if(closed)return
   closed=true
   await Promise.allSettled(tasks)
   // Includes an estimate for the counter's own lookup and write.
   await Q(source,`INSERT INTO kr_usage_day(day,requests,read_rows,written_rows,db_bytes,heartbeat)
     VALUES(?,?,?,?,?,?)
     ON CONFLICT(day) DO UPDATE SET
       requests=requests+excluded.requests,read_rows=read_rows+excluded.read_rows,
       written_rows=written_rows+excluded.written_rows,
       db_bytes=CASE WHEN excluded.db_bytes>0 THEN excluded.db_bytes ELSE db_bytes END,
       heartbeat=MAX(heartbeat,excluded.heartbeat)`,day,cron?0:1,reads+1,writes+1,size,heartbeat).run()
 }
 const finishUsage=()=>{
   if(closed||!verified)return
   const promise=finish().catch(()=>console.warn('Usage counter unavailable'))
   if(ctx?.waitUntil)ctx.waitUntil(promise)
   return promise
 }
 return {scope:{...env,DB:db,finishUsage,verifiedUser:()=>{verified=true}},wrap,finishUsage,markJob:()=>{heartbeat=now()}}
}
async function usageOverview(db,env){
 const today=utcDay()
 const [storage,daily,last]=await Promise.all([
  storageSummary(db,env),
  first(db,'SELECT * FROM kr_usage_day WHERE day=?',today),
  first(db,'SELECT MAX(heartbeat) AS last FROM kr_usage_day WHERE day>=?',today-1)
 ])
 const actual={requests:daily?.requests||0,readRows:daily?.read_rows||0,writtenRows:daily?.written_rows||0,dbBytes:daily?.db_bytes||0}
 const percent=Math.max(...Object.keys(actual).map(k=>actual[k]/usageLimits[k]*100))
 const level=Math.max(storage.level,[100,90,80].find(n=>percent>=n)||0)
 return {storage,actual,limits:usageLimits,level,reset:(today+1)*86400000,job:last?.last||0,asOf:now()}
}
async function background(env,ctx){
 const {scope,finishUsage,markJob}=measuredEnv(env,ctx,true)
 const db=scope.DB
 try{
  await cleanup(scope)
  await Q(db,'DELETE FROM kr_usage_day WHERE day<?',utcDay()-30).run()
  let state=await loadWorkspace(db)
  if(state.serial&&Core.needsTick(state.work)){
    await transact(db,null,latest=>Core.generateDue(latest))
    state=await loadWorkspace(db)
  }
  if(state.serial)await flushPush(scope,state.work,state.serial)
  markJob()
 }finally{await finishUsage()}
}
