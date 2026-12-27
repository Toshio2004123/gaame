import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { randomBytes } from 'node:crypto'

// Exercise the application's own render functions and event handlers with inert element doubles.
// No browser, hosted credentials, network or production workspace is used in this test.
const code=['social','core','icons','live','cat','shared','board','forms','thread','account','usage','planning','import','push','app'].map(file=>readFileSync('src/'+file+'.js','utf8')).join('\n')
const node=()=>({
 innerHTML:'',textContent:'',hidden:false,open:false,value:'',classList:{add(){},remove(){}},
 close(){this.open=false},showModal(){this.open=true},attributes:{},setAttribute(k,v){this.attributes[k]=String(v)},focus(){},
 addEventListener(){},replaceChildren(){this.innerHTML=''}
})
const fields=new Map()
const set=(key,value='')=>fields.set(key,{...node(),id:key,value})
for(const key of ['root','screen','bar','modal','rail','shade','feedback','navigation','pet','pet-label','cat-switch'])set(key)
const document={getElementById:id=>fields.get(id),querySelector:s=>s.startsWith('#')?fields.get(s.slice(1)):null,querySelectorAll:()=>[],addEventListener(){}}
const location={hash:'',origin:'https://unit.invalid',pathname:'/'}
const history={replaceState(){location.hash=''}}
const context={
 assert,document,location,history,window:{scrollTo(){},addEventListener(){}},console,crypto,structuredClone,
 setInterval(){},clearInterval(){},clearTimeout(){},setTimeout(){},sessionStorage:{},URL,TextEncoder,
 set,fields,fake:()=>randomBytes(32).toString('hex')
}
const checks=(async function(){
const screen=()=>$('screen').innerHTML
const modal=()=>$('modal').innerHTML
signIn({setup:true})
assert.match(screen(),/管理者の初回登録/)
assert.match(screen(),/initial-file/)
assert.match(screen(),/repeatPw/)
assert.doesNotMatch(screen(),/見本|サンプル|パスワードを忘れた方/)
signIn({})
assert.match(screen(),/パスワードを忘れた方/)
assert.doesNotMatch(screen(),/参加時に一度だけ|登録後は変更できません/)
await doAction('forgot')
assert.match(screen(),/復旧コード/)
assert.match(screen(),/data-type="recover"/)
const reset=fake()
location.hash='#reset='+reset
readLink();signIn({})
assert.equal(location.hash,'')
assert(!screen().includes(reset))
assert.match(screen(),/パスワードの再設定/)
assert(!screen().includes('id="code"'))
await doAction('cancel-join')
location.hash='#activate='+fake()
readLink();signIn({})
assert.match(screen(),/ご自身でログインID/)
assert.match(screen(),/id="loginId"/)
assert.match(screen(),/参加時に一度だけ/)
assert.match(screen(),/登録後は変更できません/)
assert.match(screen(),/3〜48文字/)
assert(!screen().includes('id="username"'))
// A conflict keeps the original link and form alive, without sending an invitation code on a normal login.
const originalRequest=Data.request
const usedCode=incoming.code
const pw=fake()
set('loginId','taken')
set('pw',pw)
set('repeatPw',pw)
let askedForReplacement=false
$('loginId').select=()=>{askedForReplacement=true}
const sent=[]
Data.request=async(op,payload)=>{
 sent.push({op,payload})
 if(sent.length===1)throw Object.assign(new Error('使用中'),{status:409})
 throw new Error('停止')
}
const joinForm={id:'login-form',dataset:{type:'join'}}
await assert.rejects(accountSubmit(joinForm),/使用中/)
assert(askedForReplacement&&incoming.code===usedCode)
assert.equal($v('pw'),pw)
set('loginId','new-name')
await assert.rejects(accountSubmit(joinForm),/停止/)
assert.equal(sent[1].payload.code,usedCode)
assert.equal(sent[1].payload.login,'new-name')
await doAction('cancel-join')
await assert.rejects(accountSubmit({id:'login-form',dataset:{type:'login'}}),/停止/)
assert.deepEqual(Object.keys(sent[2].payload),['login','password'])
Data.request=originalRequest
for(const key of ['loginId','pw','repeatPw'])fields.delete(key)

location.hash='#join='+fake()
readLink();signIn({})
assert.match(screen(),/招待から登録/)
assert.match(screen(),/id="loginId"/)
assert.match(screen(),/参加時に一度だけ/)
assert.match(screen(),/id="username"/)
await doAction('cancel-join')
const test=Core.init()
const root=Core.member('確認管理者','admin','総務')
const staff=Core.member('確認社員','member','制作')
test.users.push(root,staff)
const adminData=Core.snapshot(test,root.id)
adminData.login='office01'
adminData.users[0].login='office01'
adminData.users[1].login='staff02'
adminData.invites=[{ref:Core.id(),role:'member',dept:'制作',name:'登録待ちの社員',legacy:false,expiry:Date.now()+Core.day}]
startView(adminData)
assert.match(screen(),/社員を招待/)
assert.match(screen(),/自分の業務を登録/)
assert.match($('rail').innerHTML,/Mods/)
const cats=[$('rail').innerHTML,tabby(),tabby()]
const defs=cats.flatMap(s=>Array.from(s.matchAll(/\bid="(litter-[^"]+)"/g),m=>m[1]))
assert(defs.length>=3)
assert.equal(new Set(defs).size,defs.length)
for(const art of cats){
 assert.equal((art.match(/data-cat="/g)||[]).length,3)
 for(const ref of art.matchAll(/url\(#([^)]+)\)/g))assert(art.includes('id="'+ref[1]+'"'))
}
assert.equal((cats[0].match(/data-act="pet"/g)||[]).length,3)
for(const id of ['mugi','hachi','mike'])assert(cats[0].includes('data-cat="'+id+'"'))
assert.match($('bar').innerHTML,/アカウント設定/)
assert(!screen().includes('/example'))
go('team')
assert.match(screen(),/登録待ちの社員/)
assert.match(screen(),/容量・利用状況/)
assert(canManageUsage())
const panel=capacityPanel({
 level:80,asOf:Date.now(),reset:Date.now()+1000,job:0,
 actual:{requests:1,readRows:10,writtenRows:3,dbBytes:500},
 limits:{requests:100000,readRows:5000000,writtenRows:100000,dbBytes:500000000},
 storage:{level:80,used:7200000000,cap:9000000000,maxFile:95000000,files:83}
})
assert.match(panel,/残り 1\.8 GB/)
assert.match(panel,/0\.1%未満/)
assert.match(panel,/添付の保存上限の80%/)
assert.match(panel,/実行記録なし/)
assert.match(screen(),/staff02/)
assert.match(screen(),/PW再設定/)
assert.equal((screen().match(/data-act="reset-link"/g)||[]).length,1)
newUser()
assert.match(modal(),/社員を招待/)
assert.doesNotMatch(modal(),/id="loginId"|初期パスワード|IDを指定して招待/)
assert.match(modal(),/本人が参加時に設定/)
assert.doesNotMatch(screen(),/IDを指定して招待|招待リンクのみ/)
set('loginId','stale-entry')
set('dept','  制作  ')
set('username','  確認社員  ')
set('role','member')
set('oldpw','unrelated')
assert.deepEqual(invitationRequest(),{op:'addUser',name:'確認社員',role:'member',dept:'制作'})
set('username','')
assert.deepEqual(invitationRequest(),{op:'invite',dept:'制作'})
set('role','admin')
set('for-admin')
set('invite-name')
inviteRole()
assert.match($('for-admin').innerHTML,/初回登録コードは不要です/)
assert.match($('for-admin').innerHTML,/id="oldpw"/)
assert(!$('for-admin').hidden)
assert.match($('invite-name').innerHTML,/required/)
fields.delete('for-admin')
fields.delete('invite-name')
assert.throws(()=>invitationRequest(),/氏名を入力/)
set('username','確認管理者')
assert.deepEqual(invitationRequest(),{op:'addUser',name:'確認管理者',role:'admin',dept:'制作',current:'unrelated'})
for(const id of ['loginId','dept','username','oldpw','role'])fields.delete(id)
assert.doesNotMatch(pendingInvites(),/旧形式の招待/)
adminData.invites[0].legacy=true
assert.match(pendingInvites(),/旧形式の招待/)
assert.match(pendingInvites(),/リンクを再発行してください/)
adminData.invites[0].legacy=false
shareLink('activate',fake(),Date.now()+60000)
assert.match(modal(),/本人がリンクを開いてログインID/)
assert.doesNotMatch(modal(),/指定したログインID/)

resetLinkForm(staff.id)
assert.match(modal(),/本人確認を行いました/)
assert.match(modal(),/oldpw/)
shareLink('reset',reset,Date.now()+1800000)
assert(modal().includes('/#reset='+reset))
hideDialog()
assert(!modal().includes(reset))
const backup=fake().slice(0,32)
showBackup(backup)
assert(modal().includes(backup))
hideDialog()
assert(!modal().includes(backup))
const privateTask=compose('task','','','',true)
assert(privateTask.includes('value="self" selected'))
assert.deepEqual(formState.picks.assignees,[root.id])
assert.deepEqual(formState.picks.reviewers,[root.id])
formState=null
const work=Core.apply(test,root.id,{op:'create',kind:'task',title:'本日の進捗',due:Date.now()+120000,assignees:[staff.id],reviewers:[root.id],access:'people'})
db=Core.snapshot(test,staff.id)
go('team')
assert(!screen().includes('PW再設定')&&!screen().includes('office01'))
go('home')
assert.match(screen(),/本日の進捗/)
mode='calendar';paint()
assert.match(screen(),/締切カレンダー/)
assert.match(screen(),/class=calendar/)
const workItem=item(work.id)
assert(thread(workItem).includes('業務リンクを共有'))
assert(reportForm(workItem).includes('成果物提出'))
formState=null
account()
assert.match(modal(),/復旧コードを再発行/)
assert(!canManageUsage())
assert.doesNotMatch(modal()+screen(),/容量・利用状況/)
assert.equal(await loadCapacity(true),null)
catSettings()
assert.match(modal(),/非表示/)
for(const who of ['むぎ','ハチ','みけ'])assert(modal().includes(who))
for(const mode of ['walk','sit','off']){
 db.cat=mode
 catSettings()
 assert(modal().includes(`data-id="${mode}" aria-pressed="true"`))
}

assert.match(modal(),/猫の育成/)
assert.match(thread(workItem),/テンプレートに登録/)
assert.match(privateTask,/想定工数/)
assert.match(privateTask,/繰り返し/)
assert.match(compose('task','','','',false,work.id),/業務を複製/)
assert.deepEqual(formState.picks.assignees,[])
assert.deepEqual(formState.picks.reviewers,[staff.id])
formState=null
await doAction('plan-tab','day',{})
assert.match(screen(),/本日の進捗/)
assert.match(screen(),/本日が期限/)
await doAction('plan-tab','load',{})
assert.match(screen(),/工数未入力/)
assert.equal(workload().find(r=>r.u.id===staff.id).missing,1)
await doAction('plan-tab','library',{})
assert.match(screen(),/ほかの業務から複製/)
assert.match(screen(),/本日の進捗/)
Core.apply(test,staff.id,{op:'comment',id:work.id,text:'作業を開始しています。<test>'})
Core.apply(test,root.id,{op:'create',kind:'task',title:'非公開分のステップ',due:Date.now()+120000,assignees:[root.id],reviewers:[root.id],access:'self'})
db=Core.snapshot(test,staff.id)
await doAction('plan-tab','journal',{})
assert.match(screen(),/作業を開始しています。&lt;test&gt;/)
assert.doesNotMatch(screen(),/非公開分のステップ/)
await doAction('plan-period','week',{})
assert.equal(reportPeriod().width,7*Core.day)
assert.match(journalText(),/週報/)
assert.equal(new Date(reportPeriod().start+9*Core.hour).getUTCDay(),1)
await doAction('plan-delegate','',{})
assert.match(modal(),/代理承認の設定/)
hideDialog()
await doAction('plan-handover','',{})
assert.match(modal(),/後任者/)
hideDialog()
db=adminData
go('team')
assert.match(screen(),/一括招待/)
assert.match(screen(),/data-act="reinvite"/)
notificationBox()
assert.match(modal(),/端末への通知/)
hideDialog()
console.log('Planning view checks OK')
console.log('Render checks OK: login, recovery, invitations, employee permissions, calendar, task reports and cat preferences')
})
await runInNewContext(code.slice(0,code.indexOf('Data.boot().then(startView).catch(ex=>'))+'\n;('+checks.toString()+')()',context)
