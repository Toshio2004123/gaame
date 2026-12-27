const $=id=>document.getElementById(id)
const el=(s,root=document)=>root.querySelector(s)
const els=(s,root=document)=>[...root.querySelectorAll(s)]
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const strictURL=s=>/^https?:\/\//i.test(s)
const textBlock=s=>esc(s).replace(/https?:\/\/[^\s<>"、。]+/g,url=>`<a href="${url}" rel="noreferrer noopener" target="_blank">${url}</a>`)
const I=symbol
let db=null,page='home',focusId='',prevPage='home',busy=false,revision=0,pending=false,formState=null,mode='list',month=0
let filter={name:'',person:'',project:'',status:'',deadline:'',scope:'',order:'priority',completed:true}
const me=()=>db.me
const my=()=>Core.user(db,db.me)
const uidName=id=>Core.user(db,id)?.name||'退職者'
const name=id=>esc(uidName(id))
const joinNames=ids=>ids.map(name).join('、')
const people=()=>db.users.filter(p=>p.active)
const item=id=>Core.get(db,id)
const today=()=>Core.jst(Date.now()).slice(0,10)
const localDay=t=>t?Core.jst(t).slice(0,10):''
const localTime=t=>t?Core.jst(t).slice(11,16):''
const md=t=>t?localDay(t).slice(5).replace('-','/'):'―'
const days='日月火水木金土'
function niceDate(ts,year=false){
  if(!ts)return '未設定'
  const [y,m,d]=localDay(ts).split('-')
  return (year?y+'年':'')+Number(m)+'月'+Number(d)+'日（'+days[new Date(localDay(ts)+'T12:00:00Z').getUTCDay()]+'）'
}
const niceTime=t=>t?niceDate(t)+' '+localTime(t):'未設定'
const dateInput=ts=>ts?Core.jst(ts):''
const dateValue=val=>val?Core.clock(val.slice(0,16)):0
const avatar=(id,cl='')=>`<span class="avatar av${Math.max(0,db.users.findIndex(p=>p.id===id))%6} ${cl}">${esc(Array.from(uidName(id))[0])}</span>`
const person=id=>`<span class="person">${avatar(id)}${name(id)}</span>`
const pill=(s,label)=>`<span class="pill ${s}">${esc(label||Core.labels[s]||s)}</span>`
const option=(value,title,active)=>`<option value="${esc(value)}" ${value===active?'selected':''}>${esc(title)}</option>`
const select=(id,title,choices,value='',attrs='')=>`<select aria-label="${esc(title)}" id="${id}" ${attrs}>${choices.map(x=>option(x[0],x[1],value)).join('')}</select>`
const btn=(label,act,icon='',cls='',id='',attrs='')=>`<button type="button" data-act="${act}" data-id="${esc(id)}" class="${cls}" ${attrs}>${icon?I(icon,17):''}${esc(label)}</button>`
const tool=(label,act,icon,id='',cl='',attrs='')=>btn('',act,icon,'ico '+cl,id,`title="${esc(label)}" aria-label="${esc(label)}" ${attrs}`)
const submit=(label,icon='check',cl='primary',attrs='')=>`<button type="submit" class="${cl}" ${attrs}>${icon?I(icon,17):''}${esc(label)}</button>`
const syms={project:'folder',phase:'tree',task:'list',sub:'edit'}
const stepsFor=x=>[...Core.ancestors(db,x),x]
const projectOf=i=>stepsFor(i).find(k=>k.kind==='project')
const trail=(x,include=true)=>`<div class="breadcrumbs row">${(include?stepsFor(x):Core.ancestors(db,x)).map(p=>btn(p.title,'open','','plain crumb',p.id)).join(I('right',13))||'単発業務'}</div>`
const innerTitle=(title,sub='',actions='')=>`<div class="heading split"><div class="heading-text"><h1 tabindex="-1">${esc(title)}</h1>${sub?' <div class="subhead">'+sub+'</div>':''}</div><div class="row h-actions">${actions}</div></div>`
const empty=(msg,icon='inbox',action='')=>`<div class="empty">${I(icon,29)}<p>${esc(msg)}</p>${action}</div>`
const required='<em class=required>必須</em>'
const field=(title,control,req=false,hint='')=>`<div class=field><div class=fieldlabel>${esc(title)}${req?required:''}${hint?'<small>'+esc(hint)+'</small>':''}</div>${control}</div>`
const input=(id,title,val='',req=false,kind='text',extra='')=>`<input name="${id}" id="${id}" type="${kind}" aria-label="${esc(title)}" value="${esc(val)}" ${req?'required':''} ${extra}>`
const area=(id,title,val='',rows=3,placeholder='',req=false)=>`<textarea id="${id}" rows="${rows}" name="${id}" aria-label="${esc(title)}" placeholder="${esc(placeholder)}" ${req?'required':''}>${esc(val)}</textarea>`
const fieldDate=(id,title,val,req=false)=>field(title,input(id,title,dateInput(val),req,'datetime-local'),req,'日本時間')
function initialDay(delta=2,hour=17){
  const target=Core.clock(today()+'T00:00')+Core.day*delta+hour*Core.hour
  return target
}
function sizeOf(b){
  return b>=1024**3?(b/1024**3).toFixed(1)+' GB':b>=1024**2?(b/1024**2).toFixed(1)+' MB':b>=1024?Math.ceil(b/1024)+' KB':b+' B'
}
const $v=id=>$(id)?.value??''
let noticeTimer,modalExit=null,modalOwner=''
function toast(message,t=3500){
  clearTimeout(noticeTimer)
  const live=$('feedback')
  live.textContent=message;live.classList.add('shown')
  noticeTimer=setTimeout(()=>{live.classList.remove('shown');live.textContent=''},t)
}
function cleanError(e){return e?.name==='QuotaExceededError'?'保存容量が足りません。空き容量を確認してください。':e?.message==='Failed to fetch'?'通信できません。接続を確認してやり直してください。':e?.message||'操作できません。内容を確認してください。'}
function problem(e){
  const err=cleanError(e)
  if($('modal').open){
    const box=$('dialog-error')
    if(box){box.hidden=false;box.textContent=err;box.scrollIntoView({block:'nearest'})}
  }else toast(err,5500)
}
function dialog(title,html,cls='',exit=null){
  const dlg=$('modal')
  if(modalExit)modalExit()
  modalExit=exit
  modalOwner=focusId||''
  dlg.className=cls
  dlg.innerHTML=`<div class="dialog-head split"><h2>${esc(title)}</h2>${tool('閉じる','close','close')}</div><div class="dialog-body">${html}<p class=warning id="dialog-error" hidden></p></div>`
  if(!dlg.open)dlg.showModal()
  dlg.scrollTop=0
}
function hideDialog(){
  $('modal').close()
  if(modalExit)modalExit()
  modalOwner='';modalExit=null
  $('modal').replaceChildren()
}
function confirmBox(title,why,label,callback,danger=false){
  dialog(title,`<p class=pre>${esc(why)}</p><div class=dialog-actions>${btn('キャンセル','close')}<button type=button class="${danger?'danger-fill':'primary'}" id="confirm-action">${esc(label)}</button></div>`)
  $('confirm-action').onclick=async()=>{
    hideDialog()
    try{await callback()}catch(e){problem(e)}
  }
}
function readJ(k,fallback,tab=false){try{return JSON.parse((tab?sessionStorage:localStorage).getItem(k))??fallback}catch{return fallback}}
function saveJ(k,v,tab=false){try{(tab?sessionStorage:localStorage).setItem(k,JSON.stringify(v));return true}catch{return false}}
const progressBar=p=>`<div class="progress" role=progressbar aria-label="完了率" aria-valuenow="${p??0}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p||0}%"></i></div>`
const pct=p=>p===null?'―':p+'%'
const allTasks=()=>db.items.filter(Core.task)
const isOver=(x,now=Date.now())=>!!Core.nextDeadline(x)&&Core.nextDeadline(x)<now&&!['cancel','done'].includes(Core.status(db,x))&&!Core.ancestors(db,x).some(p=>p.flag==='cancel')
const statusOf=x=>Core.status(db,x)
const workKind=x=>statusOf(x)==='done'?'完了':statusOf(x)==='review'?'確認':statusOf(x)==='fix'?'再提出':Core.isAuto(db,x)?'子業務':'提出'
function navBtn(act,key,label,icon,active=false,n=0){
 return `<button type=button class="navitem ${active?'selected':''}" data-act="${act}" data-id="${key}" ${active?'aria-current="page"':''}>${I(icon,19)}<span>${label}</span>${n?'<strong>'+n+'</strong>':''}</button>`
}
function refreshNav(){
  const review=allTasks().reduce((n,i)=>n+(Core.blocked(db,i)?0:Core.reviews(i,me()).length),0)
  const nav=el('#navigation')
  nav.innerHTML=`<div class=navgroup>
    ${navBtn('nav','home','ホーム','home',page==='home'&&mode!=='calendar')}
    ${navBtn('plan-tab','day','本日の業務','check',page==='planning')}
    ${navBtn('nav','projects','PJ・工程','folder',page==='projects'||page==='project')}
    ${navBtn('nav','mine','マイ業務','user',page==='mine'&&mode!=='calendar')}
    ${navBtn('nav','review','確認待ち','clock',page==='review',review)}
    ${navBtn('nav','calendar','カレンダー','calendar',mode==='calendar'&&['home','mine','sent'].includes(page))}
    </div><div class=navgroup>
    ${navBtn('new','task','業務依頼','send',page==='compose')}
    ${navBtn('nav','sent','依頼した業務','inbox',page==='sent'&&mode!=='calendar')}
    ${navBtn('nav','reports','業務報告','report',page==='reports'||page==='report')}
    ${navBtn('nav','threads','業務チャット','chat',page==='threads'||page==='thread')}
    </div>
    <div class=navgroup>
    ${navBtn('nav','team',my().role==='admin'?'ユーザー管理':'メンバー','people',page==='team')}
    ${navBtn('nav','trash','ゴミ箱','trash',page==='trash')}
    </div>`
  const unread=db.notifications.filter(x=>!x.read).length+(canManageUsage()&&accountUsage?.level?1:0)
  $('bar').innerHTML=`<div class=row>${tool('メニュー','menu','menu','','mobile-toggle')}<span class=workspace>社内ワークスペース</span><span id="signal" class="signal">${Data.connection()}</span></div>
    <div class="row account">
    ${tool('業務を検索','search','search')}
    <button class="ico bell" data-act=notifications aria-label="通知 ${unread}件" title="通知">${I('bell',21)}${unread?'<b>'+Math.min(99,unread)+'</b>':''}</button>
    <span class=sep></span>
    <button type="button" class="plain account-btn" data-act="account" aria-label="アカウント設定">${avatar(me())}<span>${name(me())}</span>${I('down',15)}</button></div>`
  syncCat(db.cat)
}
function shell(){
  $('root').className='signed'
  $('rail').hidden=false
  $('bar').hidden=false
  $('rail').innerHTML=`<button class="brand plain" data-act="nav" data-id="home"><i>${I('check',23)}</i>かんりくん</button><nav id=navigation></nav>${petPanel()}`
  refreshNav()
}
