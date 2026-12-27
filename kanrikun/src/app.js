// UI coordinator for the shared workspace.
const newFilter=()=>({name:'',person:'',project:'',status:'',deadline:'',order:'priority',completed:true})
const threadBox=()=>$('timeline')
const isBoard=()=>['mine','home','sent'].includes(page)
let nextDateRefresh=0
function nextBoundary(now){
 let t=Core.clock(today()+'T00:00')+Core.day
 for(const x of allTasks()){
   if(x.consult?.due>=now&&x.consult.due<t)t=x.consult.due+1
   for(const w of x.parts){
     if(w.state==='done')continue
     const due=w.state==='review'?w.reviewDue:w.due||x.due
     if(due>=now&&due<t)t=due+1
   }
 }
 return t
}
function paint(keepScroll=false){
 if(!db)return
 nextDateRefresh=nextBoundary(Date.now())
 const pos=window.scrollY
 const old=threadBox()
 const offset=old?old.scrollHeight-old.scrollTop-old.clientHeight:0
 const draft=old?$v('comment'):''
 const active=old&&document.activeElement===$('comment')
 const cursor=active?$('comment').selectionStart:0
 const libraryActive=$('library-query')&&document.activeElement===$('library-query')
 const libraryCursor=libraryActive?$('library-query').selectionStart:0
 const teamActive=$('team-search')&&document.activeElement===$('team-search')
 const teamCursor=teamActive?$('team-search').selectionStart:0
 const x=item(focusId)
 if(['thread','project'].includes(page)&&!x){page='home';focusId='';clearSources();filesToSend=[];chatPicks=[]}
 const screens={home:board,planning:planningPage,mine:board,sent:board,review:inbox,projects,project:()=>projectScreen(x),thread:()=>thread(x),threads,team:teamPage,trash:trashPage,reports:reportsList}
 refreshNav()
 document.title='かんりくん ｜ '+(x?.title||'業務管理')
 if(!screens[page])return
 $('screen').innerHTML=screens[page]()
 if(libraryActive&&$('library-query')){$('library-query').focus({preventScroll:true});$('library-query').setSelectionRange(libraryCursor,libraryCursor)}
 if(teamActive&&$('team-search')){$('team-search').focus({preventScroll:true});$('team-search').setSelectionRange(teamCursor,teamCursor)}
 if(page==='thread'){
   if(old)$('comment').value=draft
   if(active){$('comment').focus({preventScroll:true});$('comment').setSelectionRange(cursor,cursor)}
   displayLocalFiles()
   const list=threadBox()
   list.scrollTop=old&&offset>40?Math.max(0,list.scrollHeight-list.clientHeight-offset):list.scrollHeight
   loadImages()
   markSeen()
 }
 if(keepScroll)window.scrollTo(0,pos)
 else window.scrollTo(0,0)
}
function closeMenu(){$('root').classList.remove('reveal');$('shade').hidden=true}
function beforePage(){
 if(formState?.dirty)draftSave(true)
 if($('modal').open)hideDialog()
 closeMenu();clearSources()
 formState=null;filesToSend=[];chatPicks=[]
 if(!['compose','report'].includes(page))prevPage=page
 focusId=''
}
function go(to,id=''){
 const keepBoard=isBoard()&&(to==='calendar'||(mode==='calendar'&&page===to))
 beforePage()
 if(keepBoard)mode=to==='calendar'?'calendar':'list'
 else if(to==='calendar'){page='home';mode='calendar';month=0;filter=newFilter()}
 else{
  page=to;focusId=id
  if(isBoard()){filter=newFilter();mode='list'}
 }
 if(threadBox())$('screen').replaceChildren()
 paint()
}
function openItem(id){
 const x=item(id)
 if(!x)return toast('この業務は表示できません。')
 go(Core.task(x)?'thread':'project',id)
}
function formOpen(kind,parent='',editing='',date='',personal=false,source=''){
 beforePage()
 page='compose';focusId=editing
 document.title='かんりくん ｜ '+(editing?'編集':Core.kindNames[kind]+'を作成')
 $('screen').innerHTML=compose(kind,parent,editing,date,personal,source)
 refreshNav();bindEntry();window.scrollTo(0,0)
}
function reportOpen(id){
 const x=item(id)
 if(!x)return
 beforePage();page='report';focusId=id
 document.title='かんりくん ｜ 業務報告'
 $('screen').innerHTML=reportForm(x)
 refreshNav();bindEntry();window.scrollTo(0,0)
}
function back(){
 const id=focusId||formState?.parent
 if(id&&item(id))openItem(id)
 else go(prevPage==='project'?'projects':prevPage==='thread'?'threads':prevPage)
}
async function change(a,files=[]){
 const sent=await Data.act(a,files,(current,count)=>toast('添付を保存しています　'+current+' / '+count,10000))
 db=sent.view
 revision++
 if(files.length)checkCapacity(true)
 return sent.result
}
function startView(v){
 if(!v.me){signIn(v);return}
 revision++
 if($('modal').open)hideDialog()
 db=v;resetPlanning();forgetUsage();focusId='';page='home';mode='list';filter=newFilter()
 $('screen').replaceChildren()
 $('shade').hidden=true;formState=null;chatPicks=[];filesToSend=[];clearSources()
 $('feedback').classList.remove('shown')
 shell();paint()
 Data.listen(reload)
 checkCapacity()
 followLink()
}
let loading=false
async function reload(){
 if(!db)return
 if(busy||loading){pending=true;return}
 const v=revision,oldid=me()
 loading=true
 try{
  const latest=await Data.load()
  if(v!==revision||!db)return
  if(!latest.me||latest.me!==oldid){startView(latest);return}
  checkCapacity()
  if(JSON.stringify(db)===JSON.stringify(latest)){
    if(!formState&&Date.now()>=nextDateRefresh)paint(true)
    return
  }
  const removed=db.items.some(i=>!latest.items.some(k=>i.id===k.id))
  db=latest
  if(removed){
    clearSources()
    if($('modal').open)hideDialog()
    if((formState?.source&&!item(formState.source))||(focusId&&!item(focusId))||(formState?.parent&&!item(formState.parent))||(formState&&$v('parent')&&!item($v('parent')))){
      formState=null;go('home');toast('業務が削除されたか、閲覧範囲が変わりました。');return
    }
    if(formState&&$('parent'))for(const o of [...$('parent').options])if(o.value&&!item(o.value))o.remove()
  }
  if($('modal').open&&(['keyword','picker-search'].some(k=>$(k))||el('.notice-top'))){
    if($('keyword'))searchItems()
    else if(el('.notice-top'))notificationBox(!!el('[data-act=unread].selected'))
  }
  if(formState){refreshNav();return}
  if(page==='thread'&&!removed&&threadBox()){
    const old=threadBox(),x=item(focusId)
    if(x&&document.activeElement===$('comment')&&old){paint(true);return}
  }
  paint(true)
 }catch{if(db)toast('最新の情報を取得できません。自動で再接続します。')}
 finally{
  loading=false
  if(pending&&!busy){pending=false;setTimeout(reload,100)}
 }
}
async function lock(work){
 if(busy)return
 busy=true
 document.body.classList.add('sending')
 try{await work()}catch(ex){
   if($('login-error')&&!$('modal').open){$('login-error').hidden=false;$('login-error').textContent=cleanError(ex)}
   else problem(ex)
 }finally{
   busy=false;document.body.classList.remove('sending')
   if(pending){pending=false;setTimeout(reload,20)}
 }
}
async function doAction(act,id,b){
 if(act==='close'){hideDialog();return}
 if(act==='choose-code'){$(id).click();return}
 if(act==='copy-value'){await copyValue();return}
 if(act==='save-backup'){saveBackup();return}
 if(act==='forgot'){signIn({},true,$v('loginId'));return}
 if(act==='cancel-join'){if(incoming?.kind!=='work')incoming=null;signIn({});return}
 if(!db)return
 if(act==='usage'||act==='usage-refresh')return showCapacity()
 if(act.startsWith('bulk-')||act==='reinvite')return doImportAction(act,id,b)
 if(act.startsWith('push-'))return doPushAction(act,id,b)
 if(act.startsWith('plan-'))return doPlanningAction(act,id,b)
 if(act.startsWith('social-'))return doSocialAction(act,id,b)
 const x=item(id)
 switch(act){
  case 'menu':$('root').classList.add('reveal');$('shade').hidden=false;break
  case 'close-menu':closeMenu();break
  case 'nav':go(id);break
  case 'open':openItem(id);break
  case 'new':formOpen(id);break
  case 'new-own':formOpen('task','','','',true);break
  case 'work-link':shareLink('work',id);break
  case 'new-child':formOpen(childKind[x.kind],id);break
  case 'edit':formOpen(x.kind,x.parent,x.id);break
  case 'back':back();break
  case 'draft':draftSave();break
  case 'drop-draft':{
   saveJ(draftKey(),null,true)
   formState.dirty=false
   const s=formState
   if(s.type==='report')reportOpen(s.editing)
   else formOpen(s.kind,s.parent,s.editing,s.date,s.personal,s.source)
   break
  }
  case 'mode':mode=id;paint(true);break
  case 'month':month=id==='0'?0:month+Number(id);paint(true);break
  case 'open-day':openDay(b);break
  case 'date-new':formOpen('task','','',id);break
  case 'reset-filters':filter=newFilter();paint(true);break
  case 'metric':filter={...newFilter(),status:id};paint(true);break
  case 'by-person':filter.person=filter.person===id?'':id;paint(true);break
  case 'member-tasks':go('home');filter.person=id;paint();break
  case 'fold':if(fold.has(id))fold.delete(id);else fold.add(id);paint(true);break
  case 'search':searchBox();break
  case 'notifications':notificationBox();break
  case 'unread':notificationBox(true);break
  case 'read-one':{
   const n=db.notifications.find(n=>n.id===id)
   if(!n)break
   await change({op:'read',id})
   openItem(n.item);break
  }
  case 'read-all':await change({op:'read',all:true});refreshNav();notificationBox();break
  case 'pet':delight('',id);break
  case 'settings':catSettings();break
  case 'cat-mode':case 'cat':{
   const value=act==='cat'?(db.cat==='off'?'walk':'off'):id
   await change({op:'cat',mode:value});hideDialog();refreshNav()
   if(value!=='off')delight('よろしくね')
   break
  }
  case 'account':account();break
  case 'guide':guide();break
  case 'ignore-link':incoming=null;hideDialog();break
  case 'logout':case 'follow-link':{
    if(act==='logout')incoming=null
    await Data.request('logout',{});clearDrafts();startView({});break
  }
  case 'passwd':passwordForm();break
  case 'backup':passwordForm(true);break
  case 'account-history':await showHistory();break
  case 'new-user':newUser();break
  case 'reset-link':resetLinkForm(id);break
  case 'cancel-invite':case 'cancel-reset':{
    const invite=act==='cancel-invite'
    confirmBox(invite?'招待を取り消す':'再設定リンクを取り消す',invite?'この招待リンクは使えなくなります。':uidName(id)+' さんの未使用の再設定リンクを無効にします。','取り消す',()=>lock(async()=>{
      db=await Data.team(invite?{op:'cancelInvite',ref:id}:{op:'cancelReset',id});revision++;paint(true);toast('リンクを無効にしました。')
    }),true)
    break
  }
  case 'toggle-user':{
    const u=Core.user(db,id)
    confirmBox(u.active?'利用を停止':'利用を再開',u.name+' さんの利用を'+(u.active?'停止します。進行中の業務があれば、事前に担当を変更してください。':'再開します。'),u.active?'停止する':'再開する',()=>lock(async()=>{db=await Data.team({op:'enabled',id,active:!u.active});revision++;paint(true)}),u.active)
    break
  }
  case 'choose':changeChoice(b.parentElement.id,id);break
  case 'pick':openPicks(id);break
  case 'unpick':{
    const key=b.dataset.key,all=key==='chat'?chatPicks:formState.picks[key]
    updatePicks(key,all.filter(k=>k!==id));break
  }
  case 'file-add':case 'image-add':{
    $('uploadInput').accept=act==='image-add'?'image/*':''
    $('uploadInput').click();break
  }
  case 'file-remove':filesToSend.splice(Number(id),1);displayLocalFiles();break
  case 'preview':case 'download':await attachment(id,act==='preview');break
  case 'options':showOptions(x);break
  case 'access-info':{
    const ps=people().filter(p=>Core.canRead(db,x,p))
    dialog('閲覧できるメンバー',`<div class=pick-list>${ps.map(p=>'<div class="pick-person row">'+person(p.id)+'<small>'+esc(p.dept)+'</small></div>').join('')}</div>`)
    break
  }
  case 'start':await change({op:'start',id});paint(true);toast('進行中に変更しました。');break
  case 'hold':case 'resume':case 'cancel':{
    hideDialog();await change({op:act,id});paint(true);toast('状態を変更しました。');break
  }
  case 'delete':confirmBox('ゴミ箱へ移動','「'+x.title+'」と配下の項目が一覧から消えます。ゴミ箱から復元できます。','移動する',async()=>{await change({op:'delete',id});go('trash')},true);break
  case 'restore':await change({op:'restore',id});openItem(id);toast('復元しました。');break
  case 'submit-task':reportOpen(id);break
  case 'return':askReturn(id);break
  case 'approve':{
    const current=item(focusId),sub=current.timeline.find(e=>e.id===id)
    confirmBox('提出内容を承認',uidName(sub.by)+' さんの「'+current.title+'」の提出を承認します。他の確認者の承認待ちも解除されます。','承認する',()=>lock(async()=>{
      await change({op:'approve',id:current.id,ref:id});paint(true);delight('やったね！');toast(statusOf(item(current.id))==='done'?'承認しました。業務は完了です。':'この提出を承認しました。')
    }))
    break
  }
 }
}

function clearDrafts(){
 try{Object.keys(sessionStorage).filter(k=>k.startsWith('kanri-v1:')).forEach(k=>sessionStorage.removeItem(k))}catch{}
}
async function onSubmit(form){
 if(form.id.startsWith('bulk-'))return submitImport(form)
 if(form.id.startsWith('social-'))return submitSocial(form)
 if(form.id.startsWith('plan-'))return submitPlanning(form)
 switch(form.id){
  case 'entry':{
    const a=formData()
    const r=await change(a,filesToSend)
    saveJ(draftKey(),null,true);formState.dirty=false
    openItem(r.id)
    const status=({create:a.access==='self'&&a.kind==='task'?'自分の業務を登録しました。':a.kind==='task'||a.kind==='sub'?'業務を依頼しました。':'作成しました。',edit:'変更を保存しました。',submit:'確認を依頼しました。',report:'進捗を報告しました。'})[a.op]
    toast(status)
    delight(a.op==='submit'?'提出できたね！':'おつかれさま！')
    break
  }
  case 'pick-form':{
    const choices=new FormData(form).getAll('pick')
    hideDialog()
    pickerDone(choices);break
  }
  case 'chatForm':{
    const text=$v('comment')
    if(!text.trim()&&!filesToSend.length)return
    await change({op:'comment',text,id:focusId,mentions:chatPicks},filesToSend)
    chatPicks=[];filesToSend=[];$('comment').value=''
    paint(true);threadBox().scrollTop=threadBox().scrollHeight
    $('comment').focus({preventScroll:true});break
  }
  case 'return-form':{
    await change({op:'return',id:focusId,text:$v('reason'),due:dateValue($v('redue')),ref:form.dataset.ref})
    hideDialog();paint(true);threadBox().scrollTop=threadBox().scrollHeight
    toast('差し戻しました。再提出までこの版は承認できません。');break
  }
  default:await accountSubmit(form)
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-act]')||el('button[data-act=pick]',e.target.closest('.chips')||document.createElement('div'))
 if(!b||b.disabled||busy)return
 const run=()=>doAction(b.dataset.act,b.dataset.id||'',b)
 if(['cat','cat-mode','logout','follow-link','account-history','start','read-one','read-all','restore','hold','resume','cancel','preview','download'].includes(b.dataset.act))lock(run)
 else run().catch(problem)
})
document.addEventListener('submit',e=>{e.preventDefault();lock(()=>onSubmit(e.target))})
document.addEventListener('change',e=>{
 const id=e.target.id
 if(id==='uploadInput')addFiles(e.target.files)
 if(id==='backup-file'||id==='initial-file')lock(()=>readCodeFile(e.target))
 if(id==='role'&&$('for-admin'))inviteRole()
 if(['access','assignment-mode','parent','parent-rule'].includes(id))settingVis()
 if(id.startsWith('f-')){
   if(id==='f-done')filter.completed=e.target.checked
   else filter[id.slice(2)]=e.target.value
   paint(true)
 }
})
document.addEventListener('input',e=>{
 if(e.target.id==='loginId'&&e.target.hasAttribute('aria-invalid')){
   e.target.removeAttribute('aria-invalid')
   e.target.setAttribute('aria-describedby','id-terms')
   $('login-error').hidden=true
 }
 if(e.target.id==='picker-search'){
   const term=e.target.value.trim().toLowerCase()
   els('.pick-person',$('modal')).forEach(n=>n.hidden=!n.textContent.toLowerCase().includes(term))
 }
 if(e.target.id==='keyword')searchItems()
 if(e.target.id==='team-search')filterTeam()
 if(formState&&e.target.closest('#entry'))formState.dirty=true
})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('modal').open)closeMenu()
 if(e.target.id==='comment'&&e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.isComposing){
   e.preventDefault();$('chatForm').requestSubmit()
 }
})
$('modal').addEventListener('cancel',e=>{e.preventDefault();hideDialog()})
$('modal').addEventListener('click',e=>{if(e.target===$('modal')){const r=$('modal').getBoundingClientRect();if(e.clientX<r.x||e.clientX>r.right||e.clientY<r.y||e.clientY>r.bottom)hideDialog()}})
for(const ev of ['dragover','dragleave','drop'])document.addEventListener(ev,e=>{
 const drop=$('drop-zone')
 if(!drop||!e.dataTransfer?.types.includes('Files'))return
 e.preventDefault()
 drop.classList.toggle('dragging',ev==='dragover')
 if(ev==='drop')addFiles(e.dataTransfer.files)
})
document.addEventListener('paste',e=>{
 if($('uploadInput')&&!$('modal').open&&e.clipboardData?.files.length){e.preventDefault();addFiles(e.clipboardData.files)}
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)markSeen()})
window.addEventListener('pagehide',()=>{if(formState?.dirty)draftSave(true)})
window.addEventListener('hashchange',()=>{
 readLink()
 if(!incoming)return
 if(db)followLink()
 else Data.boot().then(startView).catch(problem)
})
Data.boot().then(startView).catch(ex=>{
 $('screen').innerHTML=`<div class="empty card"><h2>読み込めませんでした</h2><p>${esc(cleanError(ex))}</p><button id=again>再読み込み</button></div>`
 $('again').onclick=()=>location.reload()
})
