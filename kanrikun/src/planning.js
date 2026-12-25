
const planTabs={day:'本日の業務',load:'業務負荷',journal:'日報・週報',library:'テンプレート'}
const frequencies={daily:'毎日',weekly:'毎週',monthly:'毎月'}
let planTab='day',journalDay='',journalWho='',journalWeek=false,libraryQuery=''
function resetPlanning(){
 planTab='day';journalDay='';journalWho='';journalWeek=false;libraryQuery=''
}
function templateFields(x){
 return {title:x.title,body:x.body,notes:x.notes,estimate:x.estimate,required:x.required,priority:x.priority,
   parentMode:x.parentMode,mode:x.mode==='lead'?'any':x.mode,by:me(),owner:me(),assignees:x.access==='self'?[me()]:[],
   reviewers:[me()],cc:[],access:x.access==='self'?'self':'people',allow:[],exclude:[],groups:[]}
}
function planningFields(kind,x,editing){
 const r=x?.repeat,canRepeat=kind==='task'&&(!editing||x?.by===me())
 return `<div class=plan-fields>${field('想定工数',input('estimate','担当者1人あたりの想定時間',x?.estimate||'',false,'number','step="0.01" min="0" max="1000000" placeholder="例　1.5"'),false,'時間 / 人')}
 ${canRepeat?field('繰り返し',select('frequency','繰り返し',[['','なし'],...Object.entries(frequencies)],r?.freq||'')):''}</div>
 ${canRepeat?`<div id="period-row" ${r?'':'hidden'}>${field('繰り返しの終了日',input('period-end','終了日',localDay(r?.until),false,'date'),false,'空欄で無期限')}
 <p class=hint>設定した日時を基準に、期限をずらして作成します。宛先と公開範囲を引き継ぎ、添付や履歴、子業務は含めません。全員が閉じている間の分は、次にサイトを開いたときに作成します。</p></div>`:''}`
}
function planFormData(){
 const out={}
 if($('estimate'))out.estimate=Number($v('estimate'))
 if($('frequency')){
  out.repeatFreq=$v('frequency')
  out.repeatUntil=out.repeatFreq&&$v('period-end')?Core.clock($v('period-end')+'T00:00')+Core.day-1:0
 }
 return out
}
function seriesInfo(x){
 const r=x.repeat
 if(!r)return ''
 const controls=x.canEdit?(r.paused?(x.by===me()&&r.error!=='期間終了'?btn('再開','plan-resume','play','compact',x.id):''):btn('一時停止','plan-pause','pause','compact',x.id))+btn('解除','plan-stop','','compact danger',x.id):''
 return `<div class=series-info><div class=split><b>${frequencies[r.freq]}の依頼</b><small>${r.paused?esc(r.error||'停止中'):Core.blocked(db,x)?'保留中':'次回　'+niceTime(r.next)}</small></div>
 ${r.until?`<small>${niceDate(r.until,true)}まで</small>`:''}${controls?`<div class=row>${controls}</div>`:''}</div>`
}
function planningSummary(x){
 const pin=db.templates?.includes(x.id)
 return `${x.estimate?`<div class="split summary-line"><span>想定工数</span><b>${x.estimate} 時間 / 人</b></div>`:''}${seriesInfo(x)}
 <div class="row plan-tools">${btn('複製','plan-copy','doc','compact',x.id)}${btn(pin?'テンプレートから外す':'テンプレートに登録','plan-pin','folder','compact',x.id,`aria-pressed="${!!pin}"`)}</div>`
}
function planningPage(){
 const header=innerTitle(planTabs[planTab],niceDate(Date.now(),true)+'　閲覧できる業務のみ表示',btn('代理承認','plan-delegate','people')+btn('業務を作成','new','plus','primary','task'))
 return header+`<nav class=plan-tabs aria-label="業務の集計と再利用">${Object.entries(planTabs).map(([k,v],n)=>btn(v,'plan-tab',['check','people','report','folder'][n],k===planTab?'current':'',k,k===planTab?'aria-current="page"':'')).join('')}</nav>`+
 ({day:dayPage,load:loadPage,journal:journalPage,library:libraryPage})[planTab]()
}
function agenda(uid){
 const rows=[]
 for(const x of allTasks()){
  if(Core.blocked(db,x))continue
  const c=x.consult
  if(c&&[c.by,c.to].includes(uid))rows.push({x,kind:'chat',due:c.due,label:c.to===uid?'要回答':consultTitle(c),note:uidName(c.to===uid?c.by:c.to)+' さん　'+c.reason})
  if(Core.isAuto(db,x))continue
  for(const w of x.parts){
   if(w.state==='done')continue
   if(w.state==='review'){
    const author=x.timeline.find(e=>e.id===w.sub)?.by
    if(w.reviewers.includes(uid))rows.push({x,kind:'review',due:w.reviewDue,label:w.deputyFor?'代理確認':'要確認',note:uidName(author)+' さんの提出'+(w.deputyFor?' ／ '+uidName(w.deputyFor)+' さんの代理':'')})
    else if(author===uid)rows.push({x,kind:'sent',due:w.reviewDue,label:'承認待ち',note:w.reviewers.map(uidName).join('、')+' さんに依頼済み'})
   }else if(w.people.includes(uid))rows.push({x,kind:'task',due:w.due||x.due,label:w.state==='fix'?'再提出':'提出',note:x.estimate?`${x.estimate} 時間`:'',state:w.state})
  }
 }
 const rank={'緊急':0,'高':1,'通常':2,'低':3}
 return rows.sort((a,b)=>(a.due||Infinity)-(b.due||Infinity)||rank[a.x.priority]-rank[b.x.priority])
}
function dayPage(){
 const now=Date.now(),end=Core.clock(today()+'T00:00')+Core.day,rows=agenda(me())
 const groups=[['締切超過',[]],['本日が期限',[]],['確認・相談',[]],['進行中・これから',[]],['提出済み',[]]]
 for(const r of rows){
   const index=r.kind==='sent'?4:r.due&&r.due<now?0:r.due&&r.due<end?1:r.kind!=='task'?2:3
   groups[index][1].push(r)
 }
 const d=db.deputy
 return (d?.end>now?`<div class="plan-deputy split"><p>${name(d.to)} さんに代理承認を設定　${niceTime(d.start)} 〜 ${niceTime(d.end)}</p>${btn('変更','plan-delegate','','compact')}</div>`:'')+
 `<div class="plan-stats">${groups.slice(0,3).map(([label,v],n)=>`<div class="${n===0&&v.length?'late':''}"><small>${label}</small><b>${v.length}<span> 件</span></b></div>`).join('')}</div>`+
 (rows.length?groups.map(([title,list])=>!list.length?'':`<section class="card plan-card"><div class="split"><h2>${title}</h2><small>${list.length}件</small></div>${list.map(r=>{
  const {x,due}=r,over=due&&due<now
  return `<div class=agenda-row>${pill(r.kind==='sent'?'idle':r.kind==='chat'?'consult':over?'fix':r.kind==='review'?'review':'active',r.label)}
  <div>${shortTitle(x)}${r.note?`<small class=plan-note>${esc(r.note)}</small>`:''}</div>
  <time class="${over?'urgent':''}">${due?md(due)+'　'+localTime(due):'期限なし'}</time>
  ${btn(r.kind==='chat'?'相談を見る':r.kind==='review'?'確認する':'開く','open','right','compact',x.id)}</div>`
 }).join('')}</section>`).join(''):`<section class=card>${empty('対応が必要な業務はありません。','check',btn('業務一覧へ','nav','list','','home'))}</section>`)
}
function workload(){
 const rows=db.users.map(u=>({u,h:0,missing:0,work:0,late:0,review:0}))
 const lookup=new Map(rows.map(r=>[r.u.id,r]))
 const now=Date.now()
 for(const x of Core.units(db)){
  if(Core.blocked(db,x))continue
  for(const w of x.parts){
   if(w.state==='done')continue
   const review=w.state==='review',due=review?w.reviewDue:w.due||x.due
   for(const id of review?w.reviewers:w.people){
    const r=lookup.get(id)
    if(!r)continue
    if(due&&due<now)r.late++
    if(review){r.review++;continue}
    r.work++
    if(x.estimate)r.h+=x.estimate
    else r.missing++
   }
  }
 }
 return rows.filter(r=>r.u.active||r.work||r.review).sort((a,b)=>b.h-a.h||b.work-a.work||b.review-a.review)
}
function loadPage(){
 const rows=workload(),peak=Math.max(16,...rows.map(r=>r.h))
 return `<section class="card plan-card"><div class=split><h2>メンバー別の負荷</h2>${btn('業務を引き継ぐ','plan-handover','people')}</div>
 <p class=hint>保留を除く未提出の担当分を集計します。想定工数は担当者ごとに計上し、代表提出は代表者に計上します。確認待ちと工数未入力の件数も表示します。</p>
 <div class=load-head><span>担当者</span><span>想定工数</span><span>担当</span><span>要確認</span><span>期限超過</span></div>
 ${rows.map(r=>{
  const level=r.h>=16||r.work>=8?'high':r.h>=8||r.work>=4?'medium':'low'
  return `<div class=load-row><button type=button class="plain" data-act="member-tasks" data-id="${r.u.id}">${person(r.u.id)}${r.u.active?'':'（停止中）'}</button>
  <div class="load-hours ${level}"><div class=split><b>${r.missing===r.work&&r.work?'未入力':Number(r.h.toFixed(2))+' 時間'}</b><small>${level==='high'?'多め':level==='medium'?'やや多め':''}${r.missing?'　未入力 '+r.missing+'件':''}</small></div><div><i style="width:${r.h/peak*100}%"></i></div></div>
  <span><small>担当 </small>${r.work}件</span><span><small>要確認 </small>${r.review}件</span><span class="${r.late?'urgent':''}"><small>超過 </small>${r.late}件</span></div>`
 }).join('')}<p class=hint>目安は「やや多め」が8時間または4件以上、「多め」が16時間または8件以上です。実際の勤務時間とは異なります。</p></section>`
}

function reportPeriod(){
 const selected=journalDay||today()
 const day=Core.clock(selected+'T00:00')
 const start=journalWeek?day-((new Date(selected+'T12:00:00Z').getUTCDay()+6)%7)*Core.day:day
 const width=(journalWeek?7:1)*Core.day
 return {start,end:start+width,width}
}
function journalText(){
 const {start,end}=reportPeriod(),uid=journalWho||me()
 const sections={'提出・報告':[],'承認された成果物':[],'確認・差し戻し':[],'相談・回答':[],'依頼・作業':[],'コメント':[]}
 const entries=[]
 for(const x of db.items){
  for(const e of x.timeline){
   if(e.at<start||e.at>=end)continue
   const credited=e.type==='approve'&&x.timeline.find(s=>s.id===e.ref)?.by===uid
   if(credited)entries.push({x,e,group:'承認された成果物',title:'承認者　'+uidName(e.by)})
   if(e.by!==uid)continue
   const group=({report:'提出・報告',submit:'提出・報告',complete:'提出・報告',resubmit:'提出・報告',approve:'確認・差し戻し',return:'確認・差し戻し',consult:'相談・回答',resolve:'相談・回答',comment:'コメント',created:'依頼・作業',start:'依頼・作業',handover:'依頼・作業',resume:'依頼・作業',hold:'依頼・作業',cancel:'依頼・作業'})[e.type]
   if(group)entries.push({x,e,group,title:e.type==='consult'?consultTitle(e):Core.events[e.type]})
  }
 }
 entries.sort((a,b)=>a.e.at-b.e.at)
 for(const {x,e,group,title} of entries){
  const when=(journalWeek?md(e.at)+' ':'')+localTime(e.at)
  const content=group==='承認された成果物'?'':[e.subject,e.text].filter(Boolean).join('　').replace(/\s+/g,' ')
  sections[group].push(`・${when}　${title}　${x.title}${content?'　'+content.slice(0,100)+(content.length>100?'…':''):''}`)
 }
 const heading=`${journalWeek?'週報':'日報'}　${uidName(uid)}\n${niceDate(start,true)}${journalWeek?' 〜 '+niceDate(end-1,true):''}`
 const text=Object.entries(sections).filter(([,logs])=>logs.length).map(([group,logs])=>`【${group}　${logs.length}件】\n${logs.join('\n')}`)
 if(!text.length)text.push('この期間に記録された活動はありません。')
 if(start<=Date.now()&&Date.now()<end){
  const todo=agenda(uid).filter(r=>r.kind!=='sent')
  if(todo.length)text.push('【現在の対応予定】\n'+todo.map(r=>`・${r.due?niceTime(r.due):'期限なし'}　${r.label}　${r.x.title}`).join('\n'))
 }
 return [heading,...text].join('\n\n')
}
function journalPage(){
 return `<section class="card plan-card">
 <div class="split report-ctrl"><div class=seg>${btn('日報','plan-period','',journalWeek?'':'selected','day')}${btn('週報','plan-period','',journalWeek?'selected':'','week')}</div>
 <div class="row report-date">${btn('前へ','plan-move','','compact','-1')}${input('journal-day','日付',journalDay||today(),true,'date')}${btn('次へ','plan-move','','compact','1')}${btn('今日','plan-move','','compact','0')}</div>
 ${select('journal-who','社員',db.users.map(u=>[u.id,u.name+(u.active?'':'（停止中）')]),journalWho||me())}</div>
 <p class=hint>閲覧できる履歴から自動作成します。週の始まりは月曜です。非公開の内容を含む場合があるため、共有前に宛先と内容を確認してください。</p>
 <pre id="journal-result" class=journal-text>${esc(journalText())}</pre>
 <div class="row journal-actions">${btn('テキスト保存','plan-save','save')}${btn('本文をコピー','plan-clipboard','doc','primary')}</div>
 </section>`
}
function libraryList(){
 const query=libraryQuery.toLowerCase().trim()
 const tasks=allTasks().filter(x=>!query||[x.title,x.body,x.notes].join(' ').toLowerCase().includes(query)).sort((a,b)=>b.updated-a.updated)
 const pinned=tasks.filter(x=>db.templates?.includes(x.id))
 const series=tasks.filter(x=>x.repeat&&(x.by===me()||x.canEdit))
 const section=(title,arr,seriesOnly=false)=>`<section class="card plan-card"><h2>${title}　${arr.length}件</h2>${arr.map(x=>`<div class="split library-line"><div>${shortTitle(x)}<small>${name(x.by)}　${md(x.created)}作成</small></div>${seriesOnly?seriesInfo(x):planningSummary({...x,estimate:0,repeat:null})}</div>`).join('')||'<p class=hint>該当する業務はありません。</p>'}</section>`
 return section('自分のテンプレート',pinned)+(series.length?section('繰り返しの管理',series,true):'')+section('ほかの業務から複製',tasks.filter(x=>!pinned.includes(x)))
}
function libraryPage(){
 return `<div class="card plan-card split"><p class=hint>よく使う依頼を登録すると、ここから最新の内容を複製できます。<br>公開範囲の変更により閲覧できなくなった業務は表示されません。</p>${input('library-query','テンプレートを検索',libraryQuery,false,'search','placeholder="件名・本文・備考で検索"')}</div>
 <div id=library-list>${libraryList()}</div>`
}
function delegateDialog(){
 const d=db.deputy,valid=d?.end>Date.now()
 const options=people().filter(u=>u.id!==me()).map(u=>[u.id,u.name+(u.dept?' ／ '+u.dept:'')])
 dialog('代理承認の設定',`<form id=plan-delegate>
 <p>指定期間中、自分宛ての確認を代理者も承認・差し戻しできます。本人の閲覧権限は変わりません。</p>
 <p class=hint>代理者が閲覧できる業務に限ります。代理者自身の提出は除きます。操作は履歴に残ります。</p>
 ${valid?`<div class=series-info>設定中　${name(d.to)} さん　${niceTime(d.start)} 〜 ${niceTime(d.end)}</div>`:''}
 ${options.length?field('代理者',select('delegate-to','代理者',[['','選択してください'],...options],valid?d.to:'','required'),true)+fieldDate('delegate-start','開始日時',valid?d.start:Date.now(),true)+fieldDate('delegate-end','終了日時',valid?d.end:initialDay(1,18),true):'<p class=hint>選択できるほかのメンバーがいません。</p>'}
 <div class=dialog-actions>${valid?btn('解除','plan-revoke','','danger'):''}${btn('閉じる','close')}${options.length?submit('設定を保存'):''}</div></form>`)
}
function handoverDialog(){
 const optionList=users=>users.map(u=>[u.id,u.name+(u.dept?' ／ '+u.dept:'')+(u.active?'':'（停止中）')])
 dialog('業務を引き継ぐ',`<form id=plan-handover><p class=hint>編集できる未完了の業務から、担当者・責任者・確認者をまとめて変更します。作成者と前任者の閲覧権限は維持されます。</p>
 <div class=plan-fields>${field('前任者',select('handover-from','前任者',optionList(db.users),me(),'required'),true)}
 ${field('後任者',select('handover-to','後任者',[['','選択してください'],...optionList(people())],'','required'),true)}</div>
 <div id=handover-list></div>
 <div class=dialog-actions>${btn('キャンセル','close')}${submit('選択した業務を引き継ぐ','check','primary','id="transfer-action" disabled')}</div></form>`,'large')
}
function handoverCandidates(){
 const from=$v('handover-from'),to=$v('handover-to')
 const rows=allTasks().map(x=>[x,Core.transferMode(db,x,my(),from,to)]).filter(([,mode])=>mode)
 $('transfer-action').disabled=true
 $('handover-list').innerHTML=!rows.length?`<p class=hint>${from===to?'別の人を選択してください。':'引き継ぎ可能な業務がありません。'}</p>`:
 `<div class="split transfer-top"><label class=check><input type=checkbox id=transfer-all>全選択</label><small id=transfer-count>0 / ${rows.length}件</small></div>
 <div class=transfer-list>${rows.map(([x,mode])=>`<label class="check"><input type=checkbox name=transfer value="${x.id}" data-ver="${x.version}" data-mode="${mode}"><span>${esc(x.title)}<small>${md(x.due)}　${mode==='grant'?'新たに閲覧を許可':'閲覧権限あり'}</small></span></label>`).join('')}</div>
 <label class="check warning" id=transfer-warning hidden><input type=checkbox id=transfer-grant>後任者に対象業務の過去のやりとりと添付資料を含めて閲覧を許可します。</label>`
}
function handoverSelection(){
 const nodes=els('input[name=transfer]'),selected=nodes.filter(n=>n.checked)
 const grant=selected.some(n=>n.dataset.mode==='grant')
 $('transfer-all').checked=selected.length===nodes.length
 $('transfer-all').indeterminate=!!selected.length&&selected.length<nodes.length
 $('transfer-count').textContent=selected.length+' / '+nodes.length+'件'
 $('transfer-warning').hidden=!grant
 $('transfer-grant').required=grant
 $('transfer-action').disabled=!selected.length
}
async function submitPlanning(form){
 if(form.id==='plan-delegate'){
  await change({op:'delegate',to:$v('delegate-to'),start:dateValue($v('delegate-start')),end:dateValue($v('delegate-end'))})
  hideDialog();paint(true);toast('代理承認を設定しました。')
 }else if(form.id==='plan-handover'){
  const rows=els('input[name=transfer]:checked').map(n=>({id:n.value,version:Number(n.dataset.ver),mode:n.dataset.mode}))
  const from=$v('handover-from'),to=$v('handover-to'),grant=!!$('transfer-grant')?.checked
  Core.check(rows.length,'引き継ぐ業務を選んでください。')
  const result=await change({op:'handover',from,to,grant,rows})
  hideDialog();paint(true);toast(`${result.count}件を引き継ぎました。`)
 }
}
async function doPlanningAction(act,id){
 if(act==='plan-tab'&&Object.hasOwn(planTabs,id)){planTab=id;go('planning');return}
 if(act==='plan-delegate')return delegateDialog()
 if(act==='plan-handover')return handoverDialog()
 if(act==='plan-revoke')return confirmBox('代理承認を解除','代理者は今後の代理確認を行えなくなります。','解除する',()=>lock(async()=>{
  await change({op:'delegate',to:''});paint(true);toast('代理承認を解除しました。')
 }))
 if(act==='plan-period'){journalWeek=id==='week';paint(true);return}
 if(act==='plan-move'){const p=reportPeriod();journalDay=id==='0'?'':localDay(p.start+Number(id)*p.width);paint(true);return}
 if(act==='plan-clipboard'){
  if(!navigator.clipboard?.writeText)return toast('本文を選択してコピーしてください。')
  try{await navigator.clipboard.writeText($('journal-result').textContent);toast('本文をコピーしました。')}
  catch{toast('本文を選択してコピーしてください。')}
  return
 }
 if(act==='plan-save'){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\ufeff',$('journal-result').textContent],{type:'text/plain;charset=utf-8'}))
  a.download=(journalWeek?'週報':'日報')+'_'+localDay(reportPeriod().start)+'.txt'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);return
 }
 const x=item(id)
 if(!x)return toast('業務が更新されました。')
 if(act==='plan-copy')return formOpen('task',x.kind==='task'&&x.parent&&!Core.blocked(db,item(x.parent))?x.parent:'','','',false,x.id)
 if(act==='plan-pin'){
  const active=!db.templates?.includes(id)
  return lock(async()=>{await change({op:'pin',id,active});paint(true);toast(active?'自分のテンプレートに登録しました。':'テンプレートから外しました。')})
 }
 const action=act.slice(5),labels={pause:'一時停止',resume:'再開',stop:'解除'}
 if(Object.hasOwn(labels,action))return confirmBox('繰り返しを'+labels[action],'「'+x.title+'」の繰り返しを'+labels[action]+'します。作成済みの業務は残ります。'+(action==='resume'?'停止期間の分は作成せず、次回から再開します。':''),labels[action]+'する',()=>lock(async()=>{
  await change({op:'series',id,version:x.version,action});paint(true);toast('繰り返しを'+labels[action]+'しました。')
 }))
}
document.addEventListener('input',e=>{
 if(e.target.id==='library-query'){libraryQuery=e.target.value;$('library-list').innerHTML=libraryList()}
})
document.addEventListener('change',e=>{
 const t=e.target,id=t.id
 if(id==='frequency')$('period-row').hidden=!t.value
 if(id==='journal-day'){journalDay=t.value;paint(true)}
 if(id==='journal-who'){journalWho=t.value;paint(true)}
 if(['handover-from','handover-to'].includes(id))handoverCandidates()
 if(id==='transfer-all'||t.name==='transfer'){
  if(id==='transfer-all')for(const n of els('input[name=transfer]'))n.checked=t.checked
  $('transfer-grant').checked=false
  handoverSelection()
 }
})
