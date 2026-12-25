const artMime=['image/png','image/jpeg','image/gif','image/webp','image/avif']
const viewable=file=>artMime.includes(file.type)
const fileMap=x=>new Map(x.timeline.flatMap(e=>e.files).map(f=>[f.id,f]))
const fileSrcs=new Map()
function clearSources(){
  fileSrcs.forEach(v=>URL.revokeObjectURL(v))
  fileSrcs.clear()
}
async function attachmentSource(f){
  if(fileSrcs.has(f.id))return fileSrcs.get(f.id)
  const id=focusId
  const blob=await Data.file(f.id)
  Core.check(blob,'ファイルが見つかりません。')
  if(id!==focusId||!db||!item(id))return ''
  if(fileSrcs.has(f.id))return fileSrcs.get(f.id)
  const url=URL.createObjectURL(blob)
  fileSrcs.set(f.id,url)
  return url
}
function fileLine(f,preview=false){
 return `<div class="fileline ${preview?'with-thumb':''}">
 ${fileBadge(f)}
 <div class=filename><button type=button class="plain open-name" data-act="${viewable(f)?'preview':'download'}" data-id="${f.id}">${esc(f.name)}</button><small>${sizeOf(f.size)}</small></div>
 ${tool('ダウンロード','download','download',f.id)}
 </div>`
}
function loadImages(){
 const x=item(focusId)
 if(!x)return
 const map=fileMap(x)
 for(const img of els('[data-image]')){
   const f=map.get(img.dataset.image)
   if(!f||!viewable(f))continue
   attachmentSource(f).then(url=>{if(url&&img.isConnected)img.src=url}).catch(()=>{img.alt='画像を読み込めませんでした'})
 }
}
async function attachment(id,display){
 const x=item(focusId)
 const f=x&&fileMap(x).get(id)
 Core.check(f,'添付ファイルを取得できません。')
 const url=await attachmentSource(f)
 if(!url)return
 if(display&&viewable(f)){
   dialog(f.name,`<img class=full-preview src="${url}" alt="${esc(f.name)}"><div class=dialog-actions>${btn('ダウンロード','download','download','primary',f.id)}</div>`,'large')
 }else{
   const a=document.createElement('a')
   a.href=url;a.download=f.name;a.click()
 }
}
function itemActions(x){
 let s=''
 const part=Core.pickPart(x,me())
 if(Core.task(x)&&!Core.blocked(db,x)&&!x.autoDone){
   if(!x.consult&&statusOf(x)!=='done')s+=btn('相談・判断待ち','social-consult','chat','',x.id)
   if(part?.state==='idle')s+=btn('着手する','start','play','',x.id)
   if(x.assignees.includes(me())&&statusOf(x)!=='done'&&part)s+=btn(part.state==='fix'?'再提出':Core.ready(db,x)?'報告・提出':'進捗報告','submit-task','report','primary',x.id)
 }
 s+=tool('業務リンクを共有','work-link','chain',x.id,'outline')
 if(x.canEdit)s+=tool('業務の編集・その他','options','more',x.id,'outline')
 return s
}
function itemSummary(x){
 const kind=Core.task(x),pmax=Math.max(...x.timeline.map(e=>e.at))
 const reqfiles=x.timeline.filter(e=>e.type==='created'||e.type==='edit').flatMap(e=>e.files)
 const allNotes=x.notes
 return `<div class=split><h2>${kind?'業務情報':Core.kindNames[x.kind]+'の情報'}</h2>${kind?pill(statusOf(x)):itemActions(x)}</div>
 <div class=summary>
 ${x.body?'<p class="pre bodycopy">'+textBlock(x.body)+'</p>':''}
 <div class="split summary-line"><span>作成者</span>${person(x.by)}</div>
 ${!kind||x.owner!==x.by?'<div class="split summary-line"><span>責任者</span>'+person(x.owner)+'</div>':''}
 ${x.assignees.length?`<div class="split summary-line"><span>${kind?'担当者':'参加者'}</span><b>${joinNames(x.assignees)}</b></div>`:''}
 ${x.reviewers.length?`<div class="split summary-line"><span>確認者</span><b>${joinNames(x.reviewers)}</b></div>`:''}
 ${x.cc.length?`<div class="split summary-line"><span>CC</span><b>${joinNames(x.cc)}</b></div>`:''}
 ${x.start?`<div class="split summary-line"><span>開始日</span><b>${niceTime(x.start)}</b></div>`:''}
 ${x.due?`<div class="split summary-line"><span>${kind?'提出':'完了'}期限</span><b>${niceTime(x.due)}</b></div>`:''}
 ${x.reviewDue?`<div class="split summary-line"><span>確認期限</span><b>${niceTime(x.reviewDue)}</b></div>`:''}
 ${kind?`<div class="split summary-line"><span>優先度</span><b>${x.priority}</b></div>
 <div class="split summary-line"><span>提出方法</span><b>${Core.isAuto(db,x)?'全子業務で自動完了':x.mode==='each'?'各自が提出':x.mode==='lead'?'代表者 '+name(x.lead):x.required?'成果物必須':'完了報告のみ'}</b></div>`:''}
 <div class="split summary-line"><span>公開範囲</span>${btn(visibilityText(x),'access-info','lock','plain link',x.id)}</div>
 ${kind?planningSummary(x):''}
 ${reqfiles.map(f=>fileLine(f)).join('')}
 ${allNotes?`<div class=note><small>共有備考</small><div class=pre>${textBlock(allNotes)}</div></div>`:''}
 </div>`
}
function submissionPanel(x,w){
 const e=x.timeline.find(ev=>ev.id===w.sub)
 if(!e)return ''
 const img=e.files.find(viewable),returnEvent=w.state==='fix'?x.timeline.findLast(k=>k.type==='return'&&k.ref===e.id):null
 const can=w.state==='review'&&w.reviewers.includes(me())&&!Core.blocked(db,x)
 const label=x.mode==='each'?name(e.by)+' の提出':e.type==='complete'?'完了報告':'最新の成果物'
 return `<section class="card section submission">
 <div class=split><h2>${label}</h2>${pill(w.state)}</div>
 ${img?`<button class=thumb-preview data-act=preview data-id="${img.id}"><img data-image="${img.id}" alt="${esc(img.name)}"></button>`:''}
 ${e.subject?'<h3 class=submission-title>'+esc(e.subject)+'</h3>':''}
 ${!img&&e.text?'<p class="pre st-text">'+textBlock(e.text)+'</p>':''}
 ${e.files.map(f=>fileLine(f,true)).join('')}
 <div class=summary>
 <div class="split summary-line"><span>確認者</span><b>${joinNames(w.state==='review'?w.reviewers.filter(id=>!w.deputyFor||id!==me()):e.mentions)}</b></div>
 <div class="split summary-line"><span>${returnEvent?'再提出期限':'確認期限'}</span><b class="${w.state!=='done'&&(returnEvent?w.due:w.reviewDue)<Date.now()?'urgent':''}">${niceTime(returnEvent?w.due:w.reviewDue)}</b></div>
 ${e.notes?`<div class=note><small>共有備考</small><p class=pre>${textBlock(e.notes)}</p></div>`:''}
 ${returnEvent?`<div class="note warning"><b>修正内容</b><p class=pre>${textBlock(returnEvent.text)}</p></div>`:''}
 </div>
 ${can&&w.deputyFor?'<p class="hint">'+name(w.deputyFor)+' さんの代理で確認できます。</p>':''}
 ${can?`<div class="row review-actions">${btn('差し戻す','return','','',w.sub)}${btn(x.parts.filter(p=>p.state!=='done').length===1?'承認して完了':'承認する','approve','check','primary',w.sub)}</div>`:''}
 </section>`
}
function bubble(x,e){
 const mine=e.by===me(),basic=['created','edit','start','hold','cancel','resume','restore','auto'].includes(e.type)
 const m=e.mentions.map(id=>'<span class=mention>@'+name(id)+'</span>').join(' ')
 const badge=({consult:'consult',resolve:'done',approve:'done',return:'fix',resubmit:'done',report:'review',submit:'active',complete:'review'})[e.type]||'idle'
 if(basic)return `<div class=history-event>${I(e.type==='start'?'play':'history',14)}<span>${md(e.at)} ${localTime(e.at)}　${name(e.by)} ・ ${e.type==='created'?'業務を作成':Core.events[e.type]}${e.type==='edit'?'　'+esc(e.text):''}</span>${timelineReactions(e)}</div>`
 return `<div class="msg ${mine?'own':''}">${avatar(e.by)}<div class=msg-inner>
 <div class="row by"><b>${name(e.by)}</b>${e.type!=='comment'?pill(badge,e.type==='consult'?consultTitle(e):Core.events[e.type]):''}<time>${localTime(e.at)}</time></div>
 <div class=bubble>
 ${e.subject?`<strong>${esc(e.subject)}</strong>`:''}
 <div class=pre>${m?m+' ':''}${textBlock(e.text||(!e.files.length?({approve:'承認しました。',complete:'作業が完了しました。'})[e.type]||'':''))}</div>
 ${e.files.map(f=>fileLine(f)).join('')}
 ${e.cc.length?'<small>CC　'+joinNames(e.cc)+'</small>':''}
 ${e.type==='consult'&&e.due?'<small>回答期限　'+niceTime(e.due)+'</small>':''}
 ${e.type==='return'?'<small>再提出期限　'+niceTime(e.due)+'</small>':''}
 ${e.notes&&!x.parts.some(part=>part.sub===e.id)?'<div class="note pre"><small>共有備考</small>'+textBlock(e.notes)+'</div>':''}
 </div>${timelineReactions(e)}${mine?'<small class=receipt>'+(e.read?'既読 '+e.read:'未読')+'</small>':''}
 </div></div>`
}
function timeline(x){
 let last=''
 return x.timeline.map(e=>{
    const date=localDay(e.at),fresh=last!==date
    last=date
    return (fresh?`<div class=date-divider>${niceDate(e.at,true)}</div>`:'')+bubble(x,e)
 }).join('')
}
function threads(){
 const list=[...allTasks()].sort((a,b)=>b.updated-a.updated)
 return innerTitle('業務チャット','やり取り・ファイル・確認履歴を業務ごとにまとめています。')+
 `<section class="card chatlist">${list.map(i=>{
  const last=i.timeline.at(-1)
  return `<button data-act=open data-id="${i.id}" class="plain chat-row">
   ${avatar(last.by)}
   <div><div class=row><b>${esc(i.title)}</b>${pill(statusOf(i))}${i.consult?pill('consult',consultTitle(i.consult)):''}</div>
   <p>${name(last.by)}　${esc(last.text||Core.events[last.type])}</p></div>
   <div class=trailing><small>${md(last.at)} ${localTime(last.at)}</small>${i.unread?'<b>'+i.unread+'</b>':''}</div>
  </button>`
 }).join('')||empty('業務を作成すると、ここにチャットが表示されます。','chat')}</section>`
}
function thread(x){
 const head=innerTitle('業務チャット',trail(x),itemActions(x))
 const subs=Core.kids(db,x)
 return head+consultationBanner(x)+`<div class="columns chat-columns"><section class="card chat-card" id=drop-zone>
 <div class="split threadhead"><h2>${I('chat',20)} ${esc(x.title)}</h2>${btn(visibilityText(x),'access-info','lock','plain muted',x.id)}</div>
 <div class="timeline" id="timeline">${timeline(x)}</div>
 <form id=chatForm class=chat-input>
 <div id=chatMentions>${chatPicks.length?chips('chat',chatPicks,'',false):''}</div>
 ${area('comment','コメント','',2,'この業務にコメントする…')}
 <input type=file multiple hidden id=uploadInput>
 <div id=selectedFiles></div>
 <div class=split><div class=row>${btn('メンション','pick','chatat','plain muted','chat')}${tool('ファイルを添付','file-add','paper')}${tool('画像を添付','image-add','image')}</div>${submit('送信','send')}</div>
 </form>
 </section>
 <div class=stack>
 ${x.parts.slice().sort((a,b)=>Number(b.reviewers.includes(me())&&b.state==='review')-Number(a.reviewers.includes(me())&&a.state==='review')).map(w=>submissionPanel(x,w)).join('')}
 ${subs.length?`<section class="card section"><div class=split><h2>子業務</h2><small>${subs.filter(k=>statusOf(k)==='done').length} / ${subs.length} 件完了</small></div>${subs.map(k=>`<div class="split subline">${btn(k.title,'open','','plain link',k.id)}${pill(statusOf(k))}</div>`).join('')}</section>`:''}
 <section class="card section">${itemSummary(x)}
 ${x.kind==='task'&&!Core.blocked(db,x)&&!x.autoDone&&!x.parts.some(p=>p.sub)?btn('子業務を追加','new-child','plus','full',x.id):''}
 </section></div></div>`
}
function markSeen(){
 const x=item(focusId)
 if(!x||(!x.unread&&!db.notifications.some(n=>!n.read&&n.item===x.id))||document.hidden||page!=='thread')return
 const ref=x.id
 const until=Math.max(x.timeline.at(-1).at,...db.notifications.filter(n=>n.item===ref).map(n=>n.at))
 Data.act({op:'seen',id:ref,until}).then(r=>{
    if(focusId!==ref||!db||db.me!==r.view.me)return
    const current=item(ref)
    if(current&&current.updated===x.updated)current.unread=0
    db.notifications=db.notifications.map(n=>({...n,read:n.read||n.item===ref&&n.at<=until}))
    refreshNav()
 }).catch(()=>{})
}
function showOptions(x){
 const options=[btn('編集','edit','edit','full',x.id)]
 if(!x.flag&&statusOf(x)!=='done'){
   options.push(btn('保留する','hold','pause','full',x.id),btn('中止する','cancel','close','full',x.id))
 }else if(x.flag)options.push(btn('再開する','resume','play','full',x.id))
 options.push(btn('ゴミ箱へ移動','delete','trash','full danger',x.id))
 dialog('編集と状態変更','<div class=stack>'+options.join('')+'</div>')
}
function askReturn(ref){
 dialog('差し戻す',`<form id="return-form" data-ref="${ref}">
 ${field('修正してほしい点',area('reason','修正してほしい点','',4,'修正する箇所と希望する内容を記入してください。',true),true)}
 ${fieldDate('redue','再提出期限',initialDay(2),true)}
 <div class=dialog-actions>${btn('キャンセル','close')}${submit('差し戻す','','danger-fill')}</div></form>`)
 $('reason').focus()
}
function consultTitle(c){
 return c.kind==='decision'?'判断待ち':'相談中'
}
function consultLabel(x){
 const c=x.consult
 return c?'　'+pill('consult',consultTitle(c)+' ・ '+uidName(c.to)):''
}
function consultationBanner(x){
 const c=x.consult
 if(!c)return ''
 const permitted=[c.by,c.to].includes(me())||x.canEdit
 const reader=Core.canRead(db,x,Core.user(db,c.to))
 return `<aside class="consult-banner">
   <div class="consult-title">${pill('consult',consultTitle(c))}<b>${name(c.to)} さんの${c.kind==='decision'?'判断':'回答'}待ち</b>
   ${c.due?`<small class="${c.due<Date.now()?'urgent':''}">${c.due<Date.now()?'期限超過':'回答期限'}　${niceTime(c.due)}</small>`:''}
   ${permitted?btn(c.to===me()?'回答して解決':'解決を記録','social-resolve','check','compact',x.id):''}</div>
   <p class="pre">${textBlock(c.reason)}</p>
   <small>${name(c.by)} さんから ・ ${niceTime(c.at)}</small>
   ${!reader?'<p class="warning">現在、回答者はこの業務を閲覧できません。相談者か編集者が経緯を記録して解決できます。</p>':''}
 </aside>`
}
function askConsult(x){
 const candidates=people().filter(u=>u.id!==me()&&Core.canRead(db,x,u))
 if(!candidates.length){
   dialog('相談・判断待ち','<p>この業務を閲覧できるほかのメンバーがいません。業務の公開範囲を確認してください。</p>')
   return
 }
 dialog('相談・判断待ち',`<form id="social-consult" data-item="${x.id}">
 ${field('種類',select('consult-kind','種類',[['consult','相談する'],['decision','判断を依頼する']],'consult'),true)}
 ${field('回答をお願いする人',select('consult-to','回答をお願いする人',[['','メンバーを選択'],...candidates.map(u=>[u.id,u.name+(u.dept?' ・ '+u.dept:'')])],'','required'),true)}
 ${field('相談内容・業務が止まっている理由',area('consult-reason','相談内容・業務が止まっている理由','',4,'困っていること、判断してほしいこと',true),true)}
 ${fieldDate('consult-due','回答期限（任意）',0)}
 <p class="hint">選んだ人に通知します。相談の内容と回答はこの業務を閲覧できる全員に共有されます。業務の状態や提出期限は変わりません。</p>
 <div class="dialog-actions">${btn('キャンセル','close')}${submit('相談を送る','send')}</div>
 </form>`)
}
function askResolve(x){
 const c=x.consult
 Core.check(c,'すでに解決しました。')
 dialog('回答・解決を記録',`<form id="social-resolve" data-item="${x.id}" data-ref="${c.ref}">
 <div class="consult-quote"><small>${name(c.by)} さんからの${c.kind==='decision'?'判断依頼':'相談'}</small><p class="pre">${textBlock(c.reason)}</p></div>
 ${field('回答・解決内容',area('consult-result','回答・解決内容','',4,'判断の結果や作業を再開するための方針',true),true)}
 <p class="hint">相談を解決し、内容を業務チャットに残します。業務の承認や完了は別途行ってください。</p>
 <div class="dialog-actions">${btn('キャンセル','close')}${submit('解決を記録','check')}</div>
 </form>`)
 $('consult-result').focus()
}
function timelineReactions(e){
 const ids=Core.unique(Object.values(e.reactions||{}).flat())
 return `<div class="reaction-controls" role="group" aria-label="リアクション">${Object.entries(socialReactions).map(([kind,label])=>{
   const people=e.reactions?.[kind]||[],selected=people.includes(me())
   const title=label+(people.length?'　'+people.map(uidName).join('、'):'')
   return `<button class="reaction-btn ${kind}" type="button" data-act="social-react" data-id="${e.id}" data-kind="${kind}" aria-pressed="${selected}" title="${esc(title)}">
    ${kind==='seen'?I('check',14):'<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21C9 18 2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-7 10-10 13"/></svg>'}
    ${label}${people.length?`<b>${people.length}</b>`:''}</button>`
 }).join('')}${ids.length?tool('反応したメンバーを見る','social-who','people',e.id,'mini'):''}</div>`
}
function showResponders(e){
 dialog('リアクション',Object.entries(socialReactions).map(([k,label])=>{
   const ids=e.reactions?.[k]||[]
   return `<section class="reactors"><h3>${label}　${ids.length}人</h3><div>${ids.map(id=>person(id)).join('')||'<small>まだ反応がありません。</small>'}</div></section>`
 }).join(''))
}
async function doSocialAction(act,id,b){
 if(act==='social-consult')return askConsult(item(id))
 if(act==='social-resolve')return askResolve(item(id))
 if(act==='social-who'){
   const e=item(focusId)?.timeline.find(v=>v.id===id)
   if(e)showResponders(e)
   return
 }
 if(act==='social-react')return lock(async()=>{
   const kind=b.dataset.kind,active=b.getAttribute('aria-pressed')!=='true'
   await change({op:'react',id:focusId,ref:id,kind,active})
   paint(true)
   const current=els('[data-act="social-react"]').find(el=>el.dataset.id===id&&el.dataset.kind===kind)
   current?.focus({preventScroll:true})
 })
 if(act==='social-gear')return lock(async()=>{
   const top=$('modal').scrollTop
   await change({op:'catGear',gear:id})
   refreshNav()
   catSettings()
   $('modal').scrollTop=top
   el(`[data-act="social-gear"][data-id="${id}"]`,$('modal'))?.focus({preventScroll:true})
 })
}
async function submitSocial(form){
 const id=form.dataset.item
 Core.check(id===focusId&&item(id),'業務を開き直してください。')
 const asking=form.id==='social-consult'
 if(asking){
    await change({op:'consult',id,kind:$v('consult-kind'),to:$v('consult-to'),reason:$v('consult-reason'),due:dateValue($v('consult-due'))})
 }else if(form.id==='social-resolve'){
    await change({op:'resolve',id,ref:form.dataset.ref,text:$v('consult-result')})
 }else return
 hideDialog();paint(true)
 const list=threadBox()
 if(list)list.scrollTop=list.scrollHeight
 toast(asking?'相談を送りました。':'解決内容を記録しました。')
}
