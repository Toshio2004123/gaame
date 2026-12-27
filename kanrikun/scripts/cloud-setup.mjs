// Use read-only inventory calls. Never echo auth, API or deploy output.
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createInterface} from 'node:readline/promises'
export {deploymentConfig,setup}
const root=resolve(import.meta.dirname,'..')

const digest=value=>createHash('sha256').update(value).digest('hex')
const accountPattern=/^[0-9a-f]{32}$/
const subdomainPattern=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const loginError='Cloudflare へのログインを確認できません。npx wrangler login を実行してください。'
const stateError='公開設定が一致しません。.kanri-local のバックアップとログイン先を確認してください。'
const conflict='同名の別の環境、または保存時とは異なるリソースが見つかりました。上書きを中止します。'
const workerUrl=s=>`https://${s.name}.${s.subdomain}.workers.dev`
class SetupError extends Error {}
function check(ok,message=stateError){
 if(!ok)throw new SetupError(message)
}

function deploymentConfig(s){
 return {
  name:s.name,account_id:s.account,main:'../dist/server/index.js',compatibility_date:'2026-01-01',
  workers_dev:true,preview_urls:false,
  vars:{KANRI_ORIGIN:workerUrl(s),KANRI_INSTALLATION:s.installation},
  d1_databases:[{binding:'DB',database_name:s.name+'-db',database_id:s.db,migrations_dir:'../drizzle'}],
  r2_buckets:[{binding:'BUCKET',bucket_name:s.name+'-files'}],
  triggers:{crons:['*/5 * * * *']}
 }
}

function wrangler(args,account){
 const cli=resolve(root,'node_modules/wrangler/bin/wrangler.js')
 check(existsSync(cli),'先に npm ci を実行してください。')
 const env={...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',NO_COLOR:'1',CLOUDFLARE_API_BASE_URL:'https://api.cloudflare.com/client/v4'}
 if(account)env.CLOUDFLARE_ACCOUNT_ID=account
 const cmd=spawnSync(process.execPath,[cli,...args],{
  cwd:root,env,encoding:'utf8',timeout:180000,windowsHide:true,stdio:['ignore','pipe','pipe']
 })
 if(cmd.status!==0){
  if(['auth','whoami'].includes(args[0]))throw new SetupError(loginError)
  const stage=args.slice(0,args[0]==='deploy'?1:2).join(' ')
  const code=/\[code:\s*(\d+)\]/.exec(cmd.stderr)?.[1]
  throw new SetupError(`wrangler ${stage} に失敗しました。${code?'エラー番号 '+code+'。':''}接続と権限を確認し、同じフォルダで再実行してください。`)
 }
 if(!args.includes('--json'))return
 try{return JSON.parse(cmd.stdout)}catch{throw new SetupError('Wrangler の応答を確認できません。npm ci で依存関係を復元してください。')}
}

// Only the authenticated Cloudflare inventory endpoints receive the short-lived token.
function inventory(account,auth,http){
 check(['oauth','api_token'].includes(auth?.type)&&!!auth.token,loginError)
 return async(path,message,missingWorker=false)=>{
  try{
   const r=await http(`https://api.cloudflare.com/client/v4/accounts/${account}${path}`,{
    method:'GET',redirect:'error',headers:{Authorization:`Bearer ${auth.token}`},signal:AbortSignal.timeout(20000)
   })
   const body=await r.json()
   if(missingWorker&&r.status===404&&body.errors?.some(e=>[10007,10090].includes(e.code)))return null
   if(r.ok&&body.success===true&&body.result!=null)return body.result
  }catch{}
  throw new SetupError(message)
 }
}

function privateFiles(dir){
 const path=name=>resolve(dir,name)
 function read(name){
  const p=path(name)
  check(existsSync(p)&&lstatSync(p).isFile())
  return readFileSync(p,'utf8').trim()
 }
 function create(name,content){
  writeFileSync(path(name),content+'\n',{flag:'wx',mode:0o600,flush:true})
 }
 function replace(name,value){
  const temp=name+'.'+randomUUID()
  create(temp,JSON.stringify(value,null,2))
  renameSync(path(temp),path(name))
 }
 return {path,read,create,replace}
}

function checkState(s,files){
 check(/^kanrikun-[0-9a-f]{12}$/.test(s.name)&&accountPattern.test(s.account)&&subdomainPattern.test(s.subdomain))
 check(/^[0-9a-f]{32}$/.test(s.installation))
 const raw=files.read('secrets.json')
 check(digest(raw)===s.digest)
 const keys=JSON.parse(raw)
 check(Object.keys(keys).length===2&&/^[0-9a-f]{64}$/.test(keys.KANRI_FIRST_HASH)&&/^[0-9a-f]{64}$/.test(keys.KANRI_PASSWORD_PEPPER))
 if(!s.published||existsSync(files.path('first-code.txt')))check(digest(files.read('first-code.txt'))===keys.KANRI_FIRST_HASH)
}
async function setup({project=root,cli=wrangler,http=fetch,requested=process.env.CLOUDFLARE_ACCOUNT_ID,confirm,log=console.log}={}){
 check(existsSync(resolve(project,'dist/server/index.js')),'先に npm test を実行してください。')
 const script=resolve(project,'dist/server/index.js')
 const matches=()=>readdirSync(resolve(project,'drizzle')).filter(name=>name.endsWith('.sql')).sort()
 const migrations=matches()
 check(migrations.length,'データベースの構成ファイルがありません。')
 const signature=()=>JSON.stringify([digest(readFileSync(script)),...matches().map(name=>[name,digest(readFileSync(resolve(project,'drizzle',name)))])])
 const initial=signature()
 const unchanged=()=>check(signature()===initial,'準備中に公開用ファイルが変更されました。再度テストしてから公開してください。')
 const dir=resolve(project,'.kanri-local')
 const files=privateFiles(dir)
 const fresh=!existsSync(dir)
 if(!fresh)check(lstatSync(dir).isDirectory())
 const saved=fresh?null:JSON.parse(files.read('state.json'))
 if(!fresh)checkState(saved,files)
 const who=cli(['whoami','--json'])
 check(who?.loggedIn&&who.accounts?.length,loginError)
 const account=requested||saved?.account||(who.accounts.length===1?who.accounts[0].id:'')
 check(accountPattern.test(account),'複数のアカウントがある場合は、CLOUDFLARE_ACCOUNT_ID に公開先のアカウントIDを指定してください。')
 check(who.accounts.some(a=>a.id===account)&&(!saved||saved.account===account))
 const get=inventory(account,cli(['auth','token','--json'],account),http)
 const domainError='Cloudflare の Workers & Pages で、利用する workers.dev サブドメインを先に設定してください。'
 const {subdomain}=await get('/workers/subdomain',domainError)
 check(typeof subdomain==='string'&&subdomainPattern.test(subdomain),domainError)
 const s=saved||{account,subdomain,name:'kanrikun-'+randomBytes(6).toString('hex'),installation:randomBytes(16).toString('hex')}
 check(s.subdomain===subdomain)
 const database=s.name+'-db',bucket=s.name+'-files'
 const dbInfo=async()=>{
  const items=await get('/d1/database?name='+database,'D1 の一覧を確認できません。')
  check(Array.isArray(items),'D1 の応答を確認できません。')
  return items.find(i=>i.name===database)
 }
 const bucketInfo=async()=>{
  const {buckets}=await get('/r2/buckets','R2 を利用できません。Cloudflare の R2 で利用開始手続きと権限を確認してください。')
  check(Array.isArray(buckets),'R2 の応答を確認できません。')
  return buckets.find(i=>i.name===bucket)
 }
 const checkWorker=async(mustExist)=>{
  const message='Worker を確認できません。管理画面で公開状態と権限を確認してください。'
  const worker=await get('/workers/services/'+s.name,message,true)
  if(!worker){check(!mustExist,conflict);return}
  check(s.uploadStarted&&s.db&&s.bucketDate,conflict)
  const bindings=await get(`/workers/scripts/${s.name}/bindings`,message)
  check(Array.isArray(bindings),message)
  const find=name=>bindings.find(b=>b.name===name)
  check(find('KANRI_INSTALLATION')?.text===s.installation&&
   (find('DB')?.id||find('DB')?.database_id)===s.db&&find('BUCKET')?.bucket_name===bucket,conflict)
 }
 await checkWorker(s.published)
 const db=await dbInfo(),storage=await bucketInfo()
 check(!db||s.dbStarted,conflict)
 check(!storage||s.bucketStarted,conflict)
 check(!s.db||db?.uuid===s.db,conflict)
 check(!s.bucketDate||storage?.creation_date===s.bucketDate,conflict)
 log(`アカウント　${account}\n公開予定　${workerUrl(s)}\nデータベース　${database}\n添付保存先　${bucket}`)
 log('この環境の D1・R2 を準備し、データベースを更新してログイン画面を一般公開します。R2 は無料枠超過時に課金されます。')
 check(await confirm(),'中止しました。クラウドの変更はありません。')
 unchanged()
 if(fresh)mkdirSync(dir,{mode:0o700})
 const save=()=>files.replace('state.json',s)
 const lock=files.path('setup.lock')
 check(!existsSync(lock),'公開処理が実行中です。終了後に再度お試しください。')
 files.create('setup.lock',String(process.pid))
 try{
  if(fresh){
   files.create('.gitignore','*')
   const code=randomBytes(24).toString('base64url')
   const secrets=JSON.stringify({KANRI_FIRST_HASH:digest(code),KANRI_PASSWORD_PEPPER:randomBytes(32).toString('hex')})
   files.create('first-code.txt',code)
   files.create('secrets.json',secrets)
   s.digest=digest(secrets)
   save()
  }else check(JSON.stringify(s)===JSON.stringify(JSON.parse(files.read('state.json'))))
  checkState(s,files)
  if(!db){
   s.dbStarted=true;save()
   cli(['d1','create',database,'--location','apac','--update-config=false'],account)
  }
  s.db=(db||await dbInfo())?.uuid
  check(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s.db),'D1 の作成結果を確認できません。同じフォルダで再実行してください。')
  save()
  if(!storage){
   s.bucketStarted=true;save()
   cli(['r2','bucket','create',bucket,'--location','apac','--storage-class','Standard','--update-config=false'],account)
  }
  s.bucketDate=(storage||await bucketInfo())?.creation_date
  check(!!s.bucketDate,'R2 の作成結果を確認できません。同じフォルダで再実行してください。')
  save()
  files.replace('wrangler.json',deploymentConfig(s))
  const config=['--config',files.path('wrangler.json')]
  log('データベースを更新しています。')
  unchanged()
  cli(['d1','migrations','apply','DB','--remote','--force',...config],account)
  const verify=cli(['d1','execute','DB','--remote','--json','--command','SELECT name FROM d1_migrations',...config],account)
  const rows=verify?.[0]?.results
  check(verify?.[0]?.success===true&&Array.isArray(rows)&&rows.length===migrations.length&&migrations.every(m=>rows.some(r=>r.name===m)),'データベースの更新を確認できません。公開を中止します。')
  await checkWorker(s.published)
  unchanged()
  checkState(s,files)
  check(JSON.stringify(JSON.parse(files.read('wrangler.json')))===JSON.stringify(deploymentConfig(s)))
  s.uploadStarted=true;save()
  log('アプリを公開しています。')
  cli(['deploy','--no-bundle','--strict','--secrets-file',files.path('secrets.json'),...config],account)
  await checkWorker(true)
  const route=await get(`/workers/scripts/${s.name}/subdomain`,'公開先の状態を確認できません。')
  check(route.enabled===true,'workers.dev の公開状態を確認してください。')
  s.published=true;save()
  log(`公開先　${workerUrl(s)}`)
  if(existsSync(files.path('first-code.txt')))log('初回登録は .kanri-local/first-code.txt を選択してください。管理者登録後はそのファイルだけ削除できます。')
  log('.kanri-local は更新に必要です。第三者に渡さず、安全な場所にバックアップしてください。')
  return workerUrl(s)
 }finally{unlinkSync(lock)}
}

if(import.meta.main){
 try{
  check(process.stdin.isTTY&&process.stdout.isTTY,'ターミナルから npm run cloud:setup を実行してください。')
  await setup({confirm:async()=>{
   const line=createInterface({input:process.stdin,output:process.stdout})
   try{return (await line.question('進める場合は「公開」と入力してください。 ')).trim()==='公開'}
   finally{line.close()}
  }})
 }catch(e){
  console.error(e instanceof SetupError?e.message:'公開処理を完了できませんでした。作業フォルダと .kanri-local の保存状態を確認してください。')
  process.exitCode=1
 }
}
