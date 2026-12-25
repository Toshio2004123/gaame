function baseTasks(){
  let a=allTasks().filter(i=>!Core.isAuto(db,i))
  if(page==='mine')a=a.filter(i=>i.assignees.includes(me()))
  if(page==='sent')a=a.filter(i=>i.by===me())
  return a
}
function byOrder(a,b){
  const state=x=>['done','cancel'].includes(statusOf(x))?3:Core.reviews(x,me()).length?0:isOver(x)?1:2
  const ddl=x=>Core.nextDeadline(x)||Infinity
  if(filter.order==='due')return ddl(a)-ddl(b)
  if(filter.order==='update')return b.updated-a.updated
  return state(a)-state(b)||ddl(a)-ddl(b)||b.updated-a.updated
}
function boardRows(rows){
  return rows.filter(x=>{
    if(filter.person&&!x.assignees.includes(filter.person))return false
    if(filter.project&&projectOf(x)?.id!==filter.project)return false
    const s=statusOf(x)
    if(filter.status==='late'&&!isOver(x))return false
    if(filter.status==='today'&&localDay(Core.nextDeadline(x))!==today())return false
    if(filter.status==='review'&&!x.parts.some(p=>p.state==='review'))return false
    if(filter.status&&!['late','today','review'].includes(filter.status)&&s!==filter.status)return false
    if(!filter.completed&&['done','cancel'].includes(s))return false
    if(filter.name&&!([x.title,x.body,x.notes].some(v=>v.toLowerCase().includes(filter.name.toLowerCase()))))return false
    return true
  }).sort(byOrder)
}
function metricHTML(all){
  const units=Core.units(db,all),done=units.filter(x=>statusOf(x)==='done').length
  const stats=[['全業務',units.length,'list','','#14796c'],['完了',done,'check','done','#16806e'],['確認待ち',units.filter(x=>x.parts.some(w=>w.state==='review')).length,'clock','review','#8054b9'],['期限超過',units.filter(x=>isOver(x)).length,'alert','late','#bd4237']]
  return `<div class=metrics>${stats.map(([label,n,ico,k,color])=>`<button class="metric card ${filter.status===k?'chosen':''}" data-act=metric data-id="${k}" style="--accent:${color}"><div class=split><span>${label}</span>${I(ico,20)}</div><div><b>${n}</b> 件</div></button>`).join('')}</div>`
}
function memberBars(){
 const p=people()
 return `<section class="card team-progress"><div class=split><h2>メンバー別の完了率</h2>${p.length>4?btn('全員を見る','nav','people','plain link','team'):''}</div>
 <div class=bars>${p.slice().sort((a,b)=>a.id===me()?-1:b.id===me()?1:0).map(u=>{
   const a=Core.progress(db,db.items,u.id)
   return `<button data-act="by-person" data-id="${u.id}" class="plain member-bar ${filter.person===u.id?'active':''}"><div class=split><span>${esc(u.name)}</span><b>${pct(a.percent)}</b></div>${progressBar(a.percent)}<small>${a.done} / ${a.total} 件完了</small></button>`
 }).join('')}</div></section>`
}
function filters(){
 const pj=db.items.filter(i=>i.kind==='project')
 return `<div class="row filters">
 ${select('f-person','担当者',[['','全担当者'],...db.users.map(u=>[u.id,u.name])],filter.person)}
 ${select('f-project','PJ',[['','全PJ'],...pj.map(x=>[x.id,x.title])],filter.project)}
 ${select('f-status','ステータス',[['','全ステータス'],['late','期限超過'],['today','本日期限'],...Object.entries(Core.labels)],filter.status)}
 ${mode==='list'?select('f-order','並べ替え',[['priority','対応順'],['due','期限順'],['update','更新順']],filter.order):select('f-deadline','期限の種類',[['','全期限'],['提出','提出・再提出'],['確認','確認'],['PJ','PJ'],['工程','工程']],filter.deadline)}
 ${btn('絞り込み解除','reset-filters','','')}
 ${mode==='calendar'?`<label class=check><input id="f-done" type=checkbox ${filter.completed?'checked':''}>完了も表示</label>`:''}</div>`
}
function shortTitle(x){
  const pj=projectOf(x)
  return `<div class="taskname"><button class="plain open-name" data-act=open data-id="${x.id}">${x.kind==='sub'?I('tree',15):''}${esc(x.title)}</button>
  <small>${esc(pj?.title||'単発業務')}${consultLabel(x)}${x.repeat?'　繰り返し':''}${x.priority==='緊急'||x.priority==='高'?'　<span class=urgent>優先度 '+esc(x.priority)+'</span>':''}</small></div>`
}
function taskTable(rows,withPrivacy=true){
  return `<div class=scroll-table><table class=tasktable>
  <thead><tr><th>業務名 / PJ</th><th>担当者</th><th>期限の種類</th><th>締切日時</th><th>状態</th><th>操作</th></tr></thead><tbody>${rows.map(x=>{
   const s=statusOf(x),prev=Core.nextDeadline(x),done=s==='done',over=isOver(x)
   const due=done?(x.timeline.findLast(e=>['approve','auto'].includes(e.type))?.at||x.updated):prev
   const review=Core.reviews(x,me()).length&&!Core.blocked(db,x)
   const multi=x.mode==='each'&&x.parts.length>1
   const own=Core.pickPart(x,me())&&!Core.blocked(db,x)&&Core.ready(db,x)&&!x.autoDone
   const action=review?'確認する':own&&s==='fix'?'再提出':'詳細'
   return `<tr><td>${shortTitle(x)}</td><td><span title="${joinNames(x.assignees)}">${name(x.assignees[0])}${x.assignees.length>1?' 他'+(x.assignees.length-1)+'人':''}</span></td><td>${workKind(x)}</td><td class="deadline ${over?'urgent':''}">${md(due)}　${localTime(due)}${over?'<span> 超過</span>':''}</td><td>${pill(s)}${multi?'<small>'+x.parts.filter(p=>p.state==='done').length+'/'+x.parts.length+' 承認</small>':''}</td><td>${btn(action,action==='再提出'?'submit-task':'open','','plain link',x.id)}</td></tr>`
  }).join('')}</tbody></table></div>${!rows.length?empty('該当する業務はありません。','inbox'):''}${withPrivacy&&db.hidden?'<div class="row private">'+I('lock',15)+'非公開業務あり</div>':''}`
}
function calendar(rows){
 const thisMonth=new Date(today()+'T12:00:00Z')
 const start=new Date(Date.UTC(thisMonth.getUTCFullYear(),thisMonth.getUTCMonth()+month,1,12))
 const y=start.getUTCFullYear(),m=start.getUTCMonth(),end=new Date(Date.UTC(y,m+1,0)).getUTCDate(),pad=start.getUTCDay()
 const groups=new Map()
 const add=(item,ts,type,cl,owner='')=>{
   if(!ts)return
   if(filter.deadline==='提出'?!(type==='提出'||type==='再提出'):filter.deadline&&filter.deadline!==type)return
   const day=localDay(ts)
   if(!groups.has(day))groups.set(day,[])
   groups.get(day).push({item,ts,type,cl,owner})
 }
 rows.forEach(i=>{
   if(i.flag==='cancel')return
   if(!Core.task(i)){add(i,i.due,Core.kindNames[i.kind],'phase');return}
   const st=statusOf(i)
   const done=st==='done'
   const late=t=>!done&&t<Date.now()?'late':done?'done':'active'
   if(Core.isAuto(db,i))return add(i,i.due,'提出',late(i.due))
   const seen=new Set()
   for(const w of i.parts){
     const pending=w.state==='review',complete=w.state==='done'
     const ts=pending?w.reviewDue:w.due||i.due
     const type=pending?'確認':w.state==='fix'?'再提出':'提出'
     if(seen.has(type+ts))continue
     seen.add(type+ts)
     add(i,ts,type,complete?'done':ts<Date.now()?'late':pending?'review':late(ts))
     if(!complete&&!pending&&i.reviewDue&&!seen.has('確認'+i.reviewDue)){
       seen.add('確認'+i.reviewDue);add(i,i.reviewDue,'確認','review')
     }
   }
 })
 const dayBox=d=>{
   if(d<1||d>end)return '<div class="day muted-day"></div>'
   const key=new Date(Date.UTC(y,m,d,12)).toISOString().slice(0,10)
   const list=(groups.get(key)||[]).sort((a,b)=>a.ts-b.ts)
   const tone=list.some(e=>e.cl==='late')?'late':list.every(e=>e.cl==='done')?'done':list.some(e=>e.cl==='review')?'review':'active'
   const compact=`<button type=button data-act="open-day" data-id="${key}" class="compact-day" aria-label="${key} 締切${list.length}件"><b>${d}</b>${list.length?`<span class="pill ${tone}">${list.length}件</span>`:''}</button>`
   return `<div class="day ${key===today()?'today':''}">${compact}<div class=split><b>${d}</b>${btn('','date-new','plus','ico mini',key,'aria-label="'+key+' に依頼を追加"')}</div>${list.map(e=>`<button data-act=open data-id="${e.item.id}" class="event ${e.cl}" title="${esc(e.item.title)}"><span>${localTime(e.ts)} ${e.type}</span><b>${esc(e.item.title)}</b></button>`).join('')}</div>`
 }
 return `<div class="split month-head"><h2>${y}年${m+1}月</h2><div class=row>${btn('前月','month','','','-1')}${btn('今日','month','','','0')}${btn('翌月','month','','','1')}</div></div>
 <div class="cal-scroll"><div class=calendar>${[...days].map(d=>'<div class=dayhead>'+d+'</div>').join('')}${Array.from({length:Math.ceil((pad+end)/7)*7},(_,idx)=>dayBox(idx+1-pad)).join('')}</div></div>`
}
function openDay(button){
 const key=button.dataset.id
 const entries=els('.event',button.parentElement)
 const title=niceDate(Core.clock(key+'T12:00'))+'の締切'
 const content=entries.map(entry=>entry.outerHTML).join('')
 dialog(title,`<div class=day-detail>${content||'<p class=hint>この日に締切はありません。</p>'}</div><div class=dialog-actions>${btn('この日に依頼を追加','date-new','plus','primary',key)}</div>`)
}
function board(){
 const all=baseTasks(),rows=boardRows(all),home=page==='home',cal=mode==='calendar'
 const added=home&&cal?boardRows(db.items.filter(i=>!Core.task(i))):[]
 const title=home?'業務ダッシュボード':page==='mine'?'マイ業務':'依頼した業務'
 return innerTitle(title,niceDate(Date.now(),true)+'　閲覧できる業務のみ集計',(home?btn('本日の業務','plan-tab','check','','day'):'')+btn('テンプレート','plan-tab','folder','','library')+btn('業務を作成','new','plus','primary','task'))+
 (home&&!cal&&!all.length?firstSteps():'')+
 metricHTML(all)+(home&&!cal?memberBars():'')+
 `<section class="card ledger" id="ledger"><div class="ledger-head"><div class=split><h2>${cal?'締切カレンダー':'業務一覧　'+rows.length+'件'}</h2>
 <div class=seg>${btn('一覧','mode','list',!cal?'selected':'','list')}${btn('カレンダー','mode','calendar',cal?'selected':'','calendar')}</div></div>${filters()}</div>
 ${cal?calendar([...rows,...added]):taskTable(rows)}</section>`
}
function inbox(){
 let a=allTasks().filter(i=>!Core.isAuto(db,i)).filter(x=>!Core.blocked(db,x)&&Core.reviews(x,me()).length)
 return innerTitle('確認待ち','あなたに確認が依頼されている成果物です。')+
 `<section class="card">${a.length?taskTable(a.sort(byOrder),false):empty('現在、確認待ちの成果物はありません。','check')}</section>`
}
const childKind={project:'phase',phase:'task',task:'sub'}
const fold=new Set()
function treeNode(x,level=0){
 const children=Core.kids(db,x)
 const next=childKind[x.kind],isTask=Core.task(x)
 const progress=Core.progress(db,db.items.filter(i=>i===x||Core.ancestors(db,i).includes(x)))
 const folded=fold.has(x.id)
 return `<div class="tree-line ${level===0?'root-row':''}" style="--level:${level}">
 <div class="row tree-name">${children.length?tool(folded?'展開':'折りたたむ','fold',folded?'right':'down',x.id,'mini'):I(syms[x.kind],17)}
 <div class=stacked><button class="plain open-name" data-act=open data-id="${x.id}">${esc(x.title)}</button>
 <small>${Core.kindNames[x.kind]} ・ ${isTask?joinNames(x.assignees):name(x.owner)}${x.due?' ・ '+md(x.due):''}</small></div></div>
 <div class=tree-progress><span>${pct(progress.percent)}　<small>${progress.done}/${progress.total} 件</small></span>${progressBar(progress.percent)}</div>
 <div class="row tree-actions">${isTask?pill(statusOf(x)):''}${next&&!Core.blocked(db,x)&&(!isTask||(!x.parts.some(w=>w.sub)&&!x.autoDone))?btn(Core.kindNames[next],'new-child','plus','mini-action',x.id):''}${x.canEdit?tool('編集','edit','edit',x.id):''}</div>
 </div>${folded?'':children.map(c=>treeNode(c,level+1)).join('')}`
}
function projects(){
 const top=db.items.filter(i=>!i.parent)
 return innerTitle('PJ・工程','PJを展開して、工程・業務・子業務の状況を確認できます。',btn('PJを作成','new','plus','primary','project'))+
 `<section class="card tree">${top.map(i=>treeNode(i)).join('')||empty('まずPJを作成しましょう。','folder')}${db.hidden?'<div class="row private">'+I('lock',16)+'非公開業務あり</div>':''}</section>`
}
function projectScreen(x){
 const children=Core.kids(db,x)
 return innerTitle(x.title,trail(x,false),btn('一覧','nav','folder','','projects')+btn(Core.kindNames[childKind[x.kind]]+'を追加','new-child','plus','primary',x.id))+
 `<div class="card section">${itemSummary(x)}</div><section class="card tree">${children.map(i=>treeNode(i)).join('')||empty('子項目はまだありません。','tree')}</section>`
}
