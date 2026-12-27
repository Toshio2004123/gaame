let filesToSend=[],chatPicks=[],pickerDone=null
function fileBadge(f){
 const ext=f.name.split('.').pop().toUpperCase()
 const isImg=f.type.startsWith('image/')
 return `<span class="file-icon ${isImg?'img':ext==='PDF'?'pdf':ext.startsWith('XLS')?'xls':''}">${isImg?I('image',22):esc(ext.length<=4?ext:'FILE')}</span>`
}
function filePicker(){
 return `<div class="field uploader" id=drop-zone><div class=split><div class=fieldlabel>添付資料・画像 <small id=fcount></small></div>${btn('ファイルを追加','file-add','paper','link plain')}</div>
 <input id=uploadInput type=file multiple hidden><div id=selectedFiles></div><small>1ファイル95 MBまで。複数の資料・画像を添付できます。</small></div>`
}
function displayLocalFiles(){
 const list=$('selectedFiles')
 if(!list)return
 if($('fcount'))$('fcount').textContent=filesToSend.length?filesToSend.length+'件':''
 list.innerHTML=filesToSend.length?filesToSend.map((f,i)=>`<div class=fileline>${fileBadge(f)}<div class=filename>${esc(f.name)}<small>${sizeOf(f.size)}</small></div>${tool('添付を外す','file-remove','close',String(i))}</div>`).join(''):page==='thread'?'':`<button type=button class=drop-target data-act=file-add>${I('paper',18)}ここにドラッグ、またはファイルを選択</button>`
}
function addFiles(list){
 const added=Array.from(list)
 if(added.some(f=>f.size>95000000))toast('95 MBを超えるファイルは追加できません。分割してお試しください。',5500)
 filesToSend.push(...added.filter(f=>f.size<=95000000));displayLocalFiles()
 if($('uploadInput'))$('uploadInput').value=''
 if(formState)formState.dirty=true
}
function picker(title,ids,options,onApply,multi=true){
 pickerDone=onApply
 dialog(title,`<form id=pick-form><input id=picker-search type=search aria-label=検索 placeholder="名前・部署で検索"><div class=pick-list>${options.map(u=>`<label class="pick-person row"><input type=${multi?'checkbox':'radio'} name=pick value="${u.id}" ${ids.includes(u.id)?'checked':''}>${avatar(u.id)}<span>${esc(u.name)}</span><small>${esc(u.dept)}</small></label>`).join('')||empty('選択できるメンバーがいません。','user')}</div>
 <div class=dialog-actions>${btn('キャンセル','close')}${submit('選択を反映')}</div></form>`)
 $('picker-search').focus()
}
function chips(key,ids,placeholder='指定なし',plus=true){
 return `<div class="chips ${key==='cc'||key==='exclude'?'neutral':''}" data-chips="${key}">${ids.map(id=>`<span class=chip>@${name(id)}${tool('宛先から外す','unpick','close',id,'mini','data-key="'+key+'"')}</span>`).join('')||`<span class=muted>${placeholder}</span>`}${plus?tool('メンバーを選択','pick','plus',key,'push'):''}</div>`
}
function updatePicks(key,values){
 if(key==='chat'){
   chatPicks=values
   $('chatMentions').innerHTML=values.length?chips('chat',values,'',false):''
   $('comment').focus()
   return
 }
 formState.picks[key]=values
 formState.dirty=true
 const box=el('[data-chips="'+key+'"]')
 if(box)box.outerHTML=chips(key,values,'メンバーを選択')
 if(key==='assignees'&&$('lead'))$('lead').innerHTML=values.map(id=>option(id,uidName(id),$v('lead'))).join('')
}
function openPicks(key){
 let opts=people()
 const related=key==='chat'||formState?.type==='report'?item(focusId):item($v('parent'))
 if(related)opts=opts.filter(u=>Core.canRead(db,related,u))
 if(key==='chat'||key==='cc'||key==='exclude')opts=opts.filter(u=>u.id!==me())
 const ids=key==='chat'?chatPicks:formState.picks[key]
 const titles={assignees:'担当者',reviewers:'確認者',cc:'CC',allow:'閲覧者',exclude:'閲覧させない人',chat:'メンション'}
 picker(titles[key],ids,opts,chosen=>updatePicks(key,chosen))
}
const choices=(id,values,current)=>`<div class="seg pick-one" id="${id}" data-choice="${esc(current)}">${values.map(([k,label,icon])=>btn(label,'choose',icon||'',current===k?'selected':'',k,'aria-pressed="'+(current===k)+'"')).join('')}</div>`
const choiceVal=id=>$(id)?.dataset.choice
function changeChoice(k,v){
 const box=$(k)
 box.dataset.choice=v
 for(const b of els('button',box)){
   b.classList.toggle('selected',b.dataset.id===v)
   b.setAttribute('aria-pressed',b.dataset.id===v?'true':'false')
 }
 if(k==='report-kind')setReportType()
 formState.dirty=true
}
function settingVis(){
 const access=$v('access')
 if($('access'))$('access').querySelector('option[value=all]').textContent=$v('parent')?'親項目の閲覧者全員':'全社員に公開'
 const edited=item(formState.editing)
 if(edited&&$('parent-rule')&&$('required')){
   const rollup=$v('parent-rule')==='auto'&&Core.kids(db,edited).some(i=>i.flag!=='cancel')
   if(rollup&&choiceVal('required')==='yes'){
     const wasDirty=formState.dirty
     changeChoice('required','no')
     formState.dirty=wasDirty
   }
   el('button[data-id=yes]',$('required')).disabled=rollup
 }
 for(const key of ['allow','exclude']){
  const part=$('row-'+key)
  if(part)part.hidden=key==='exclude'?access==='self':!['people','group'].includes(access)
 }
 if($('row-groups'))$('row-groups').hidden=access!=='group'
 if($('lead-field'))$('lead-field').hidden=$v('assignment-mode')!=='lead'
}
function formatNotify(label){
 return `<div class=hint-info><div class="row strong">${I('bell',17)}期限のリマインド</div><div class=timing><span>3日前</span><i></i><span>前日</span><i></i><span>6時間前</span></div>
 <p>未対応の${label}にのみ、サイト内で通知します。</p></div>`
}
function parentPicker(kind,current,old){
 if(kind==='project')return ''
 const desired={phase:'project',task:'phase',sub:'task'}[kind]
 const items=db.items.filter(x=>x.kind===desired&&(!Core.blocked(db,x)||x.id===current))
 const opts=[[ '',kind==='task'?'単発業務（PJなし）':'選んでください'],...items.map(i=>[i.id,stepsFor(i).map(p=>p.title).join(' / ')])]
 return field(kind==='task'?'所属PJ・工程':'親の'+Core.kindNames[desired],select('parent','親項目',opts,current,old?'disabled':kind==='task'?'':'required'),kind!=='task')
}
function formActions(primaryLabel){
 return btn('下書き保存','draft','save')+submit(primaryLabel,'send','primary','form="entry"')+tool('閉じる','back','close')
}
function depFields(x){
 const picks=formState.picks
 const departments=Core.unique(people().map(u=>u.dept)),access=x?.access||'people'
 return field('公開範囲',select('access','公開範囲',[['people','指定メンバーのみ'],['all','全社員に公開'],['group','部署を指定'],['self','作成者本人のみ']],access))+
 `<p class="hint">親の公開範囲内で共有します。除外した人には内容を表示しません。</p>
 <div id=row-groups>${field('共有する部署',departments.map(d=>`<label class=check><input type=checkbox name=dept value="${esc(d)}" ${x?.groups?.includes(d)?'checked':''}>${esc(d)}</label>`).join('')||'<small>所属部署がありません。</small>')}</div>
 <div id=row-allow>${field('追加の閲覧者',chips('allow',picks.allow,'追加なし'))}<p class=hint>作成者・責任者・担当者・確認者・CCを含みます。</p></div>
 <div id=row-exclude>${field('閲覧させない人',chips('exclude',picks.exclude,'除外なし'))}</div>`
}
function compose(kind='task',parent='',editing='',date='',personal=false,source=''){
 const x=editing?item(editing):source?templateFields(item(source)):null,isTask=['task','sub'].includes(kind)
 const owner=x?.owner||me()
 let preAssignees=x?.assignees||(personal?[me()]:[])
 const corePeople=x?[x.by,x.owner,...x.assignees,...x.reviewers,...x.cc]:[]
 const picks={assignees:preAssignees,reviewers:x?.reviewers||[me()],cc:x?.cc||[],allow:(x?.allow||[]).filter(a=>!corePeople.includes(a)),exclude:x?.exclude||[]}
 const title=source?'業務を複製':personal?'自分の業務を登録':(x?Core.kindNames[kind]+'を編集':({task:'業務依頼',sub:'子業務を依頼',phase:'工程を作成',project:'PJを作成'})[kind])
 const deadline=x?.due||(date?Core.clock(date+'T17:00'):initialDay(isTask?3:14))
 const isParent=kind==='task'
 formState={type:'compose',kind,editing,parent,picks,personal,source,version:editing?x?.version:undefined,date,dirty:false}
 const a=innerTitle(title,item(parent)?trail(item(parent)):'作成者　'+name(me()),formActions(editing?'変更を保存':personal?'業務を登録':isTask?'依頼を送信':'作成する'))
 return a+`<form class=columns id=entry>
 <section class="card section">
 <h2 class="row sectiontitle">${I('edit',20)}${isTask?'依頼内容':Core.kindNames[kind]+'の内容'}</h2>
 ${source?'<p class=hint-info>件名・本文・備考・提出条件をコピーしました。宛先と期限は新たに指定してください。添付・履歴・繰り返しは含まれません。</p>':''}
 ${parentPicker(kind,parent,editing?x:null)}
 ${isTask?field('優先度',choices('priority',[['低','低'],['通常','通常'],['高','高','flag'],['緊急','緊急']],x?.priority||'通常')):''}
 ${field(isTask?'件名':Core.kindNames[kind]+'名',input('subject','件名',x?.title||'',true,'text','placeholder="'+(isTask?'例　冬のセールチラシの初稿制作':'名称を入力')+'"'),true)}
 ${field(isTask?'依頼本文':'説明',area('message','本文',x?.body||'',5,isTask?'依頼の目的・作業内容・提出してほしいものをご記入ください。':'目的や範囲をご記入ください。'))}
 ${filePicker()}
 ${field('共有備考',area('remarks','共有備考',x?.notes||'',2,'閲覧できる全員に共有されます。'))}
 ${isTask?planningFields(kind,x,editing):''}
 <details class="more-settings" ${x?.mode!=='any'&&x?.mode?'open':''}><summary>${isTask?'提出方法・開始日・完了条件':'開始日・責任者'}</summary>
 ${fieldDate('start','開始日時',x?.start||0)}
 ${field('責任者',select('owner','責任者',people().map(p=>[p.id,p.name]),owner))}
 ${isTask?field('複数担当者の提出方法',select('assignment-mode','提出方法',[['any','誰か1人が提出'],['each','各自が提出（全員分の承認で完了）'],['lead','代表者が提出']],x?.mode||'any'))+
 '<div id="lead-field">'+field('代表者',select('lead','代表者',preAssignees.map(uid=>[uid,uidName(uid)]),x?.lead||''))+'</div>':''}
 ${isParent?field('子業務がある場合',select('parent-rule','親の完了条件',[['auto','全子業務の完了で自動完了'],['manual','親も別途提出して承認を受ける']],x?.parentMode||'auto'))+'<p class=hint>自動完了の場合、親の成果物提出は不要です。</p>':''}
 </details>
 </section>
 <section class="card section">
 <h2 class="row sectiontitle">${I('people',20)}${isTask?'依頼先と期限':'参加者と期限'}</h2>
 ${field(isTask?'担当者':'参加者',chips('assignees',picks.assignees,'メンバーを選択'),isTask,'メンション')}
 ${isTask?field('確認者',chips('reviewers',picks.reviewers),true,'いずれか1人の承認で完了'):''}
 ${field('CC',chips('cc',picks.cc,'メンバーを選択'),false,'初回通知のみ')}
 ${fieldDate('due',isTask?'提出期限':'完了予定',deadline,isTask)}
 ${isTask?fieldDate('review-due','確認期限',x?.reviewDue||0)+field('成果物',choices('required',[['yes','提出必須'],['no','不要']],x?.required===false?'no':'yes')):''}
 ${depFields(personal?{access:'self'}:x)}
 ${isTask?formatNotify('担当者'):''}</section>
 </form>`
}
function reportsList(){
 const own=allTasks().filter(t=>!Core.isAuto(db,t)&&!Core.blocked(db,t)&&statusOf(t)!=='done'&&t.assignees.includes(me()))
 return innerTitle('業務報告','報告・提出する業務を選んでください。',btn('日報・週報','plan-tab','report','','journal'))+
 `<section class=card>${own.map(t=>`<div class="split item-line"><div>${shortTitle(t)}</div><div class=row>${pill(statusOf(t))}${btn('報告する','submit-task','report','',t.id)}</div></div>`).join('')||empty('報告できる担当業務はありません。','report')}</section>`
}
function reportForm(x){
 const part=Core.pickPart(x,me())
 const permitted=part&&Core.ready(db,x)&&!Core.blocked(db,x)&&!x.autoDone
 const mode=permitted?(x.required?'submit':'complete'):'progress'
 const picks={reviewers:x.reviewers.slice(),cc:x.cc.filter(a=>a!==me())}
 formState={type:'report',kind:'report',editing:x.id,picks,dirty:false}
 const due=x.reviewDue>Date.now()?x.reviewDue:initialDay(3)
 return innerTitle('業務報告',trail(x),formActions('報告を提出'))+
 `<form class=columns id=entry><section class="card section">
 <h2 class="row sectiontitle">${I('report',19)}報告内容</h2>
 ${field('報告の種類',choices('report-kind',[['progress','進捗報告','list'],...(permitted?[[x.required?'submit':'complete',x.required?'成果物提出':'完了報告',x.required?'paper':'check']]:[])],mode))}
 ${!permitted?'<p class=hint>現在は進捗を報告できます。担当者・提出状況・子業務の完了条件をご確認ください。</p>':''}
 ${field('件名',input('subject','件名',x.title+(mode==='progress'?'｜進捗報告':part?.sub?'｜再提出':'｜確認のお願い'),true),true)}
 ${field('報告本文',area('message','報告本文','',5,'作業内容や確認してほしい点を記入してください。'))}
 ${filePicker()}
 ${field('共有備考',area('remarks','共有備考','',2,'閲覧できる全員に共有されます。'))}
 </section><section class="card section">
 <h2 class="row sectiontitle">${I('people',20)}確認の設定</h2>
 ${field('確認者',chips('reviewers',picks.reviewers),true,'メンション')}
 ${field('CC',chips('cc',picks.cc,'メンバーを選択'),false,'初回通知のみ')}
 <div id=report-extra>${fieldDate('review-due','確認期限',due,true)}</div>
 ${field('公開範囲','<div class="row shared-info">'+I('lock',16)+visibilityText(x)+'</div>')}
 <p class=hint>業務と同じ閲覧範囲で共有します。</p>
 <div id=report-hint>${formatNotify('確認者')}<p class="row hint">${I('check',17)}確認者1人の承認で提出を確定</p></div>
 </section></form>`
}
function setReportType(){
 const progress=choiceVal('report-kind')==='progress'
 $('report-extra').hidden=progress
 $('review-due').disabled=progress
 $('report-hint').hidden=progress
 const subj=$v('subject'),title=item(focusId).title
 if(subj.startsWith(title+'｜'))$('subject').value=title+(progress?'｜進捗報告':'｜確認のお願い')
}
function visibilityText(x){
 const n=people().filter(u=>Core.canRead(db,x,u)).length
 if(x.access==='self')return '作成者のみ'
 if(x.access==='all'&&!x.exclude.length&&!x.parent)return '全社員'
 return '閲覧できるメンバー '+n+'人'
}
function draftKey(){return 'kanri-v1:'+me()+':'+[formState.personal?'personal':formState.kind,formState.editing,formState.parent].join(':')+(formState.source?':copy:'+formState.source:'')}
function draftSave(quiet=false){
 if(!formState||!$('entry'))return
 const values=Object.fromEntries(els('input[id]:not([type=file]),textarea[id],select[id]',$('entry')).map(n=>[n.id,n.value]))
 const choices=Object.fromEntries(els('[data-choice]',$('entry')).map(n=>[n.id,n.dataset.choice]))
 const groups=els('input[name=dept]:checked',$('entry')).map(e=>e.value)
 const saved=saveJ(draftKey(),{values,choices,groups,picks:formState.picks,ver:formState.version},true)
 if(!quiet)toast(saved?'このタブに下書きを保存しました。添付は開き直したときに再選択してください。':'下書きを保存できませんでした。',5000)
}
function bindEntry(){
 const draft=readJ(draftKey(),null,true)
 if(draft&&draft.ver===formState.version){
   for(const [k,v] of Object.entries(draft.values))if($(k))$(k).value=v
   for(const [k,v] of Object.entries(draft.picks))updatePicks(k,v)
   for(const [k,v] of Object.entries(draft.choices))if(els('button',$(k)).some(b=>b.dataset.id===v))changeChoice(k,v)
   for(const box of els('[name=dept]',$('entry')))box.checked=draft.groups?.includes(box.value)
   $('entry').insertAdjacentHTML('beforebegin','<div class="draft-banner split"><span>このタブの下書きを復元しました。</span>'+btn('破棄','drop-draft','','plain link')+'</div>')
   formState.dirty=false
 }
 if($('period-row'))$('period-row').hidden=!$v('frequency')
 if(formState.type==='compose')settingVis()
 else setReportType()
 displayLocalFiles()
}
function formData(){
 const {kind,editing,picks,version}=formState
 const text=$v('message').trim(),notes=$v('remarks'),title=$v('subject').trim()
 Core.check(title,'件名を入力してください。')
 if(kind==='report'){
    const progress=choiceVal('report-kind')==='progress'
    Core.check(picks.reviewers.length,'確認者を指定してください。')
    if(progress||item(focusId).required)Core.check(text||filesToSend.length,'報告本文を記入するか、ファイルを添付してください。')
    return {op:progress?'report':'submit',id:focusId,subject:title,text,notes,mentions:picks.reviewers,cc:picks.cc,due:progress?0:dateValue($v('review-due'))}
 }
 return {op:editing?'edit':'create',id:editing,version,kind,parent:$v('parent'),title,notes,body:text,owner:$v('owner'),...picks,...planFormData(),
   due:dateValue($v('due')),reviewDue:dateValue($v('review-due')),start:dateValue($v('start')),mode:$v('assignment-mode'),lead:$v('lead'),parentMode:$v('parent-rule'),
   priority:choiceVal('priority'),required:choiceVal('required')!=='no',access:$v('access'),groups:els('input[name=dept]:checked').map(e=>e.value)}
}
