// Offline only. The Wrangler double records commands, API double accepts only GET.
import assert from 'node:assert/strict'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {existsSync,mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,unlinkSync,statSync} from 'node:fs'
import {resolve} from 'node:path'
import {setup} from '../scripts/cloud-setup.mjs'

const roots=[]
function fixture(){
 mkdirSync(resolve(import.meta.dirname,'../dist'),{recursive:true})
 const project=mkdtempSync(resolve(import.meta.dirname,'../dist/.kanri-test-'))
 roots.push(project)
 const path=name=>resolve(project,'.kanri-local',name)
 const read=name=>readFileSync(path(name),'utf8').trim()
 mkdirSync(resolve(project,'dist/server'),{recursive:true})
 writeFileSync(resolve(project,'dist/server/index.js'),'// offline')
 mkdirSync(resolve(project,'drizzle'))
 writeFileSync(resolve(project,'drizzle/0000_test.sql'),'SELECT 1;')
 const account='a'.repeat(32),token=randomBytes(16).toString('hex')
 const state={db:null,bucket:null,bindings:null,active:true,subdomain:'example',migrated:true,enabled:true}
 const ops=[],messages=[]
 const cli=(args,id)=>{
  const [op,sub]=args
  if(op==='whoami')return {loggedIn:true,accounts:[{id:account}]}
  assert.equal(id,account)
  if(op==='auth')return {type:'oauth',token}
  ops.push(args)
  if(op==='d1'&&sub==='create'){
   assert(!state.db)
   state.db={name:args[2],uuid:randomUUID()}
   if(state.interrupt)throw Error('Interrupted after provisioning')
  }else if(op==='r2'){
   assert(!state.bucket)
   assert.equal(args[2],'create')
   state.bucket={name:args[3],creation_date:'2026-01-01T00:00:00.000Z'}
  }else if(op==='d1'&&sub==='migrations'){
   assert(args.includes('--remote'))
  }else if(op==='d1'&&sub==='execute'){
   assert(args.includes('--remote'))
   return [{success:true,results:state.migrated?[{name:'0000_test.sql'}]:[]}]
  }else if(op==='deploy'){
   assert(args.includes('--strict')&&args.includes('--no-bundle'))
   assert.equal(args[args.indexOf('--secrets-file')+1],path('secrets.json'))
   const config=JSON.parse(read('wrangler.json'))
   assert.equal(config.account_id,account)
   assert.equal(config.d1_databases[0].database_id,state.db.uuid)
   assert.equal(config.r2_buckets[0].bucket_name,state.bucket.name)
   assert.equal(config.workers_dev,true)
   assert.equal(config.preview_urls,false)
   assert.equal(config.routes,undefined)
   assert.equal(config.vars.KANRI_ORIGIN,'https://'+config.name+'.example.workers.dev')
   assert.deepEqual(config.triggers.crons,['*/5 * * * *'])
   state.bindings=[{name:'DB',id:state.db.uuid},{name:'BUCKET',bucket_name:state.bucket.name},{name:'KANRI_INSTALLATION',text:config.vars.KANRI_INSTALLATION}]
  }else assert.fail('Unexpected Wrangler call')
 }
 const http=async(url,opts)=>{
  const prefix=`https://api.cloudflare.com/client/v4/accounts/${account}/`
  assert(url.startsWith(prefix))
  assert.equal(opts.method,'GET')
  assert.equal(opts.redirect,'error')
  assert.equal(opts.headers.Authorization,'Bearer '+token)
  const resource=url.slice(prefix.length)
  const success=result=>Response.json({result,success:true})
  if(resource==='workers/subdomain')return success({subdomain:state.subdomain})
  if(resource.startsWith('d1/database?name='))return success(state.db?[state.db]:[])
  if(resource==='r2/buckets')return state.active?success({buckets:state.bucket?[state.bucket]:[]}):Response.json({success:false},{status:403})
  if(resource.startsWith('workers/services/'))return state.bindings?success({}):Response.json({success:false,errors:[{code:10090}]},{status:404})
  if(resource.endsWith('/bindings'))return success(state.bindings)
  if(resource.endsWith('/subdomain'))return success({enabled:state.enabled})
  assert.fail('Unexpected API read')
 }
 const run=opts=>setup({project,requested:account,cli,http,confirm:async()=>true,log:m=>messages.push(m),...opts})
 return {project,run,path,read,ops,messages,state,token}
}

try{
 const a=fixture()
 await assert.rejects(a.run({confirm:async()=>false}),/中止/)
 assert(!existsSync(a.path('state.json')))
 await assert.rejects(a.run({confirm:async()=>{
  writeFileSync(resolve(a.project,'dist/server/index.js'),'// changed')
  return true
 }}),/変更されました/)
 assert(!existsSync(a.path('state.json')))
 a.state.active=false
 await assert.rejects(a.run(),/R2/)
 a.state.active=true;a.state.bindings=[]
 await assert.rejects(a.run(),/上書き/)
 a.state.bindings=null;a.state.subdomain=''
 await assert.rejects(a.run(),/サブドメイン/)
 assert.deepEqual(a.ops,[])
 const b=fixture()
 b.state.interrupt=true
 await assert.rejects(b.run(),/Interrupted/)
 b.state.interrupt=false
 const code=b.read('first-code.txt')
 assert.equal(b.read('.gitignore'),'*')
 assert.match(code,/^[a-zA-Z0-9_-]{32}$/)
 const keys=JSON.parse(b.read('secrets.json'))
 assert.equal(keys.KANRI_FIRST_HASH,createHash('sha256').update(code).digest('hex'))
 if(process.platform!=='win32')assert.equal(statSync(b.path('secrets.json')).mode&0o777,0o600)
 b.state.migrated=false
 await assert.rejects(b.run(),/データベースの更新/)
 assert(!b.ops.some(a=>a[0]==='deploy'))
 b.state.migrated=true
 b.state.enabled=false
 await assert.rejects(b.run(),/公開状態/)
 b.state.enabled=true
 const published=await b.run()
 assert.match(published,/^https:\/\/kanrikun-[a-f0-9]{12}\.example\.workers\.dev$/)
 unlinkSync(b.path('first-code.txt'))
 assert.equal(await b.run(),published)
 assert(!existsSync(b.path('first-code.txt')))
 assert.deepEqual(JSON.parse(b.read('secrets.json')),keys)
 assert.equal(b.ops.filter(args=>args[1]==='create').length,1)
 assert.equal(b.ops.filter(args=>args[0]==='r2').length,1)
 const surfaced=JSON.stringify([...b.ops,...b.messages,b.read('wrangler.json'),b.read('state.json')])
 for(const secret of [b.token,code,...Object.values(keys)])assert(!surfaced.includes(secret))
 const before=b.ops.length
 await assert.rejects(b.run({requested:'c'.repeat(32)}),/公開設定/)
 b.state.bindings[2].text='another-installation'
 await assert.rejects(b.run(),/上書き/)
 unlinkSync(b.path('secrets.json'))
 await assert.rejects(b.run(),/公開設定/)
 assert.equal(before,b.ops.length)
 console.log('Cloud setup offline checks passed: explicit consent, account binding, no subscription, names, migrations, verification, retries and secret isolation')
}finally{
 for(const dir of roots)rmSync(dir,{recursive:true,force:true})
}
