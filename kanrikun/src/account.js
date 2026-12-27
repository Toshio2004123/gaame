function account(){
 const u=my()
 const html=`<div class="account-summary row">${avatar(u.id)}<div><h3>${name(u.id)}</h3><small>${esc(u.dept||'部署未設定')} ・ ${u.role==='admin'?'管理者':'一般社員'}</small><p>ログインID　${esc(db.login)}</p></div></div>
 <div class="account-menu stack">${canManageUsage()?btn('容量・利用状況','usage','list','full'):''}${btn('パスワードを変更','passwd','lock','full')}${btn('復旧コードを再発行','backup','history','full')}${btn('アカウントの操作履歴','account-history','list','full')}${btn('端末への通知','push-settings','bell','full')}${btn('代理承認の設定','plan-delegate','people','full')}${btn('猫の設定','settings','paw','full')}${btn('使い方','guide','book','full')}${btn('ログアウト','logout','logout','full')}</div>`
 dialog('アカウント',html)
}
function catSettings(){
 const choices=[['walk','おさんぽ','歩いたり、伸びをしたり、居眠りしたりします。'],['sit','おすわり','静かに座り、まばたきや尻尾の動きを見せます。'],['off','非表示','メニューから3匹を隠し、動きを止めます。']]
 dialog('Mods ・ 猫の設定',`<div class="cat-demo">${tabby()}</div>
 <div class="cat-names"><span>むぎ<small>茶トラ</small></span><span>ハチ<small>ハチワレ</small></span><span>みけ<small>三毛</small></span></div>
 <p class="hint">メニューで好きな猫をタップして、なでてみてください。</p>
 <div class="pick-list">${choices.map(([key,v,more])=>`<button type="button" class="plain cat-choice" data-act="cat-mode" data-id="${key}" aria-pressed="${db.cat===key}"><span><b>${v}</b><small>${more}</small></span>${db.cat===key?I('check',20):''}</button>`).join('')}</div>
 ${growthSettings()}
 <p class="hint">自分の画面だけに反映されます。端末の「動きを減らす」設定にも対応しています。</p>`,'cat-settings')
}
function guide(){
 const admin=my().role==='admin'
 dialog('かんりくんの使い方',`<div class="guide stack">
 ${admin?`<section><h3>メンバーを招待する</h3><p>「ユーザー管理」の「社員を招待」からリンクを発行し、本人だけに渡してください。「一括招待」ではExcel・CSVや貼り付けで社員を追加し、1人ずつ専用リンクを発行できます。ログインIDとパスワードは参加する本人が決めます。</p></section>`:''}
 <section><h3>業務を依頼する</h3><p>担当者、提出期限、確認者を選びます。公開範囲は最初は指定メンバーだけです。自分用の業務も登録できます。</p></section>
 <section><h3>進捗を伝える・提出する</h3><p>「マイ業務」で該当の業務を開き、「報告・提出」を選びます。本文・ファイル・画像を添えて、進捗報告か確認依頼を送れます。やり取りは業務チャットに残ります。</p></section>
 <section><h3>成果物を確認する</h3><p>「確認待ち」で成果物を開き、承認するか、修正点と再提出期限を指定して差し戻します。確認者のうち1人の承認でその提出が確定します。</p></section>
 <section><h3>本日の業務と日報を確認する</h3><p>「本日の業務」から担当分と相談を確認できます。「業務負荷」はメンバー別の未提出件数と工数、「日報・週報」は選んだ期間の作業記録を表示します。日報は内容を確認してからコピー・保存できます。</p></section>
 <section><h3>同じ依頼を繰り返す</h3><p>業務の詳細から「テンプレートに登録」を選ぶと、件名や本文を複製できます。毎日・毎週・毎月の定例業務には、依頼画面の「繰り返し」を使います。次回分には宛先と公開範囲も引き継ぎます。</p></section>
 <section><h3>相談・判断を依頼する</h3><p>業務チャットの「相談・判断待ち」で相手と期限を指定します。解決したら回答を記録します。「確認済み」「ありがとう」はメッセージへの反応で、提出の承認は別に行います。</p></section>
 <section><h3>代理承認と引き継ぎ</h3><p>休暇前にはアカウントの「代理承認の設定」で期間を指定します。担当者の変更にはメンバー一覧の「引き継ぎ」を使います。閲覧者が増える場合は、過去のやり取りも共有されます。</p></section>
 <section><h3>端末通知と猫の設定</h3><p>アカウントで「端末への通知」をオンにすると、この端末で通知を受け取れます。猫の設定で「おさんぽ」を選ぶと、3匹がそれぞれ自由に過ごします。担当業務の完了数に応じて小物を使えます。</p></section>
 <section><h3>ログインに困ったとき</h3><p>「パスワードを忘れた方」から本人用の復旧コードを使って再設定できます。一般社員は管理者にも再設定リンクを依頼できます。管理者は復旧コードを大切に保管してください。</p></section></div>`)
}
function firstSteps(){
 const admin=my().role==='admin'
 return `<section class="first-steps card"><div><h2>${admin?'チームの業務を始めましょう':'最初の業務を登録しましょう'}</h2>
 <p>${admin?'社員を招待すると、担当者を指定して業務を依頼できます。':'依頼が届くと、ここに進捗が表示されます。'} 自分用の業務は本人だけが閲覧できます。</p></div>
 <div class="row start-actions">${admin?btn('社員を招待','new-user','people','primary'):''}${btn('自分の業務を登録','new-own','plus')}${btn('使い方','guide','book','plain link')}</div></section>`
}
function pendingInvites(){
 if(!db.invites?.length)return ''
 return `<section class="card invites"><div class="split"><h2>登録待ち　${db.invites.length}件</h2><small>招待から48時間有効</small></div>
 ${db.invites.map(i=>`<div class="split pending-row"><div><b>${esc(i.name||'氏名を本人が入力')}</b> ${i.legacy?'<span class="warning">旧形式の招待です。リンクを再発行してください。</span>':''}
 <small>${esc(i.dept||'部署未設定')} ・ ${i.role==='admin'?'管理者':'一般'} ・ ${niceTime(i.expiry)}まで</small></div>
 <div class=row>${i.ref?btn('再発行','reinvite','','compact',i.ref)+btn('取り消す','cancel-invite','','compact danger',i.ref):''}</div></div>`).join('')}
 </section>`
}
function teamPage(){
 const admin=my().role==='admin'
 const add=admin?btn('容量・利用状況','usage','list')+btn('操作履歴','account-history','history')+btn('一括招待','bulk-invite','people')+btn('社員を招待','new-user','plus','primary'):''
 return innerTitle(admin?'ユーザー管理':'メンバー',people().length+'人が利用中 ・ 閲覧できる業務のみ集計',btn('業務負荷','plan-tab','list','','load')+btn('引き継ぎ','plan-handover','people')+add)+
 (admin?`<div id=capacity-hint>${usageAlert()}</div>`+pendingInvites():'')+
 `<div class="card team-card">
 <div class="split team-filter"><h2>メンバー一覧</h2><input type="search" id="team-search" aria-label="メンバーを検索" placeholder="${admin?'氏名・部署・IDで検索':'氏名・部署で検索'}" value="${esc(teamQuery)}"></div>
 <div class="scroll-table"><table class="member-table"><thead><tr><th>氏名${admin?' / ID':''}</th><th>部署・権限</th><th>完了 / 担当</th><th>完了率</th><th>状態${admin?' / 最終ログイン':''}</th><th>操作</th></tr></thead>
 <tbody>${db.users.map(u=>{
  const p=Core.progress(db,db.items,u.id)
  const canReset=admin&&u.active&&u.role==='member'
  return `<tr data-member="${u.id}" ${teamMatches(u)?'':'hidden'}><td>${person(u.id)}${u.login?'<small class="login-id">'+esc(u.login)+'</small>':''}</td>
  <td>${esc(u.dept||'―')}<small>${u.role==='admin'?'管理者':'一般'}</small></td>
  <td>${p.done} / ${p.total}</td><td class=team-total>${pct(p.percent)}${progressBar(p.percent)}</td>
  <td>${pill(u.active?'done':'idle',u.active?'利用中':'停止中')}${admin?'<small>'+(u.lastLogin?niceTime(u.lastLogin):'未ログイン')+'</small>':''}</td>
  <td><div class="row team-actions">${btn('業務','member-tasks','','plain link',u.id)}
  ${canReset?btn(u.resetUntil?'再発行':'PW再設定','reset-link','lock','compact',u.id):''}
  ${admin&&u.id!==me()?btn(u.active?'停止':'再開','toggle-user','','compact',u.id):''}</div>
  ${u.resetUntil?`<div class="row active-reset"><small>再設定 ${localTime(u.resetUntil)}まで</small>${btn('取消','cancel-reset','','plain link danger',u.id)}</div>`:''}</td></tr>`
 }).join('')}</tbody></table></div><p class="empty" id="no-member" ${db.users.some(teamMatches)?'hidden':''}>該当するメンバーはいません。</p></div>
 ${admin?'<p class="footnote">再設定の前に本人確認を行ってください。管理者のパスワードは本人用の復旧コードで再設定します。</p>':''}`
}
let teamQuery=''
const teamMatches=u=>[u.name,u.dept,u.login].filter(Boolean).join(' ').toLowerCase().includes(teamQuery.trim().toLowerCase())
function filterTeam(){
 teamQuery=$v('team-search')
 for(const row of els('[data-member]'))row.hidden=!teamMatches(Core.user(db,row.dataset.member))
 $('no-member').hidden=db.users.some(teamMatches)
}
function notificationBox(unreadOnly=false){
 const notices=db.notifications.filter(n=>!unreadOnly||!n.read)
 dialog('お知らせ',`<div class="split notice-top"><div class=seg>${btn('すべて','notifications','',!unreadOnly?'selected':'')}${btn('未読','unread','',unreadOnly?'selected':'')}</div>${btn('すべて既読','read-all','check','plain link')}</div>
 <div id=capacity-notice>${usageAlert()}</div>
 ${btn('端末への通知','push-settings','bell','full')}
 <div class=list-box>${notices.map(n=>`<button type=button class="plain notice ${n.read?'':'is-new'}" data-act=read-one data-id="${n.id}">
 <span class="notice-mark ${n.kind}">${I(n.kind==='overdue'||n.kind==='escalate'?'alert':n.kind==='done'?'check':n.kind==='mention'?'chat':'bell',17)}</span>
 <span><b>${esc(item(n.item)?.title)}</b><span>${esc(n.message)}</span><small>${n.by?name(n.by)+' ・ ':''}${md(n.at)} ${localTime(n.at)}</small></span></button>`).join('')||empty('お知らせはありません。','bell')}</div>`,'notices')
}
function searchBox(){
 dialog('業務を検索','<input id=keyword type=search placeholder="業務名、内容、備考、ファイル名、コメント" aria-label="検索語"><div class="list-box" id=matches></div>','notices')
 searchItems();$('keyword').focus()
}
function searchItems(){
 const key=$v('keyword').trim().toLowerCase()
 $('matches').innerHTML=db.items.filter(i=>[i.title,i.notes,i.body,...i.timeline.flatMap(e=>[e.text,e.notes,e.subject,...e.files.map(f=>f.name)])].some(s=>s&&s.toLowerCase().includes(key))).map(i=>`<button class="plain result" data-act=open data-id="${i.id}">${I(syms[i.kind],17)} <span>${esc(i.title)}</span><small>${Core.kindNames[i.kind]}</small></button>`).join('')||empty('該当する業務はありません。','search')
}
function trashPage(){
 return innerTitle('ゴミ箱','閲覧・編集権限のある項目を復元できます。')+
 `<section class=card>${db.trash.map(t=>`<div class="split item-line"><div><b>${esc(t.title)}</b><small>${Core.kindNames[t.kind]} ・ ${niceTime(t.deleted)}に削除</small></div>${btn('復元','restore','history','',t.id)}</div>`).join('')||empty('ゴミ箱は空です。','trash')}</section>`
}
const loginField=(hint=false,value='')=>field('ログインID',input('loginId','ログインID',value,true,'text',(hint?'aria-describedby="id-terms" ':'')+'autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="48" pattern="[a-zA-Z0-9._\\-]{3,48}" title="半角英数字と . _ - の3～48文字"'),true,hint?'半角英数字と . _ - の3〜48文字':'')
const pwField=(title='パスワード',id='pw',fresh=true)=>field(title,input(id,title,'',true,'password',fresh?'minlength="10" maxlength="512" autocomplete="new-password"':'maxlength="512" autocomplete="current-password"'),true,fresh&&id!=='repeatPw'?'10文字以上':'')
const repeatField=()=>pwField('パスワードの確認','repeatPw')
const currentField=()=>pwField('ご自身の現在のパスワード','oldpw',false)
const deptField=()=>field('部署',input('dept','部署','','','text','autocomplete="off"'))
function newUser(){
 dialog('社員を招待',`<form id="member-form">
 <p>ログインIDとパスワードは、招待を受けた本人が参加時に設定します。</p>
 <div id="invite-name">${inviteName(false)}</div>
 ${deptField()}
 ${field('権限',select('role','権限',[['member','一般社員'],['admin','管理者']],'member'))}
 <div id="for-admin" hidden></div>
 <p class="hint">招待リンクは48時間有効です。1人が1回だけ使えます。</p>
 <div class="dialog-actions">${btn('キャンセル','close')}${submit('招待リンクを発行','chain')}</div></form>`)
}
function inviteName(admin,value=''){
 return field('氏名',input('username','氏名',value,admin,'text','autocomplete="off"'),admin,admin?'管理者は氏名の指定が必要です':'空欄の場合は参加者が入力します')
}
function inviteRole(){
 const admin=$v('role')==='admin'
 $('invite-name').innerHTML=inviteName(admin,$v('username'))
 $('for-admin').hidden=!admin
 $('for-admin').innerHTML=admin?'<p class="warning">管理者は社員の招待・利用停止・パスワード再設定リンクの発行ができます。</p><p class="hint">追加の管理者は招待リンクから登録できます。初回登録コードは不要です。復旧コードは登録時に本人だけに表示されます。</p>'+currentField():''
}
function invitationRequest(){
 const name=$v('username').trim(),dept=$v('dept').trim(),role=$v('role')
 Core.check(name||role!=='admin','管理者の氏名を入力してください。')
 if(!name)return {op:'invite',dept}
 const request={op:'addUser',name,dept,role}
 if(role==='admin')request.current=$v('oldpw')
 return request
}
function passwordForm(backupOnly=false){
 dialog(backupOnly?'復旧コードを再発行':'パスワードを変更',`<form id="${backupOnly?'backup':'password'}-form">
 <p>${backupOnly?'以前の復旧コードを無効にして、新しいコードを表示します。':'変更後は、ほかの端末からログアウトします。復旧コードも新しくなります。'}</p>
 ${currentField()}${backupOnly?'':pwField('新しいパスワード')+repeatField()}
 <div class=dialog-actions>${btn('キャンセル','close')}${submit(backupOnly?'再発行する':'変更を保存')}</div></form>`)
}
function resetLinkForm(id){
 const u=Core.user(db,id)
 dialog('パスワード再設定リンクを発行',`<form id="reset-link-form" data-id="${u.id}">
 <div class="account-summary row">${avatar(u.id)}<div><h3>${name(id)}</h3><small>${esc(u.dept)}　ID　${esc(u.login)}</small></div></div>
 <p>対面や登録済みの連絡先で本人確認を行い、リンクを本人だけにお渡しください。30分間有効で、一度だけ使えます。</p>
 ${u.resetUntil?'<p class="warning">前の再設定リンクは無効になります。</p>':''}
 <label class="check confirm-id"><input type="checkbox" id="identity-confirmed" required>本人確認を行いました</label>
 ${currentField()}
 <div class="dialog-actions">${btn('キャンセル','close')}${submit('再設定リンクを発行','chain')}</div></form>`)
}
function shareLink(kind,value,expiry=0){
 const info={
  reset:['パスワード再設定リンク','再設定する社員本人にだけお渡しください。ログインIDも必要です。再設定後はすべての端末からログアウトします。'],
  activate:['招待リンク','招待した社員本人だけにお渡しください。本人がリンクを開いてログインIDとパスワードを設定します。'],
  join:['招待リンク','受け取った人が登録できます。1人にだけ、個別にお渡しください。'],
  work:['業務リンク','この業務を閲覧できる人だけがログイン後に開けます。公開範囲は変わりません。']
 }[kind]
 const url=location.origin+'/#'+kind+'='+value
 dialog(info[0],`<p>${info[1]}</p>${expiry?`<p class="token-limit">${I('clock',17)}${niceTime(expiry)}まで ・ 1回限り</p>`:''}
 ${field(info[0],input('share-value',info[0],url,false,'text','readonly autocapitalize="none" autocomplete="off" spellcheck="false"'))}
 <p class="hint" id="copy-done" role="status">${expiry?'閉じると、このリンクを再表示できません。':''}</p>
 <div class="dialog-actions">${btn('閉じる','close')}${btn('リンクをコピー','copy-value','chain','primary')}</div>`)
}
function showBackup(value,changed=false){
 dialog(changed?'再設定完了 ・ 新しい復旧コード':'本人用の復旧コード',`<div class="backup-box">
 <p>${changed?'新しいパスワードでログインできます。':''}パスワードを忘れたときに、ログインIDとこのコードで再設定できます。<b>この画面でのみ表示します。</b></p>
 <div class="recovery-key" id="private-value">${esc(value)}</div>
 <div class="row key-actions">${btn('コードを保存','save-backup','download','primary')}${btn('コピー','copy-value','chain')}</div>
 <p class="hint" role="status" id="copy-done"></p>
 <p class="hint-info">コードを他の人に渡さず、パスワードと別に保管してください。以前のコードは使えません。管理者の復旧にはこのコードが必要です。</p>
 <div class="dialog-actions">${btn(changed?'ログインへ':'閉じる','close','check')}</div></div>`)
}
async function copyValue(){
 const value=$('share-value')||$('private-value')
 try{await navigator.clipboard.writeText(value.value||value.textContent);$('copy-done').textContent='コピーしました。'}
 catch{
  if(value.select)value.select()
  else window.getSelection().selectAllChildren(value)
  $('copy-done').textContent='選択した内容をコピーしてください。'
 }
}
function saveBackup(){
 const url=URL.createObjectURL(new Blob([$('private-value').textContent+'\n'],{type:'text/plain;charset=utf-8'}))
 const a=document.createElement('a')
 a.href=url;a.download='kanrikun-recovery-'+today()+'.txt';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),2000)
 $('copy-done').textContent='ファイルの保存先を確認してください。'
}
async function showHistory(){
 const labels={batchInvite:'社員を一括招待',reinvite:'招待を再発行',join:'アカウント登録',invite:'社員を招待',adminInvite:'管理者を招待',cancelInvite:'招待を取消',backup:'復旧コードを再発行',resetIssued:'再設定リンクを発行',resetRevoked:'再設定リンクを取消',resetUsed:'リンクでパスワードを再設定',backupUsed:'復旧コードでパスワードを再設定',changePassword:'パスワードを変更',suspended:'利用停止',activated:'利用再開'}
 const events=(await Data.request('account-history')).history
 dialog('アカウントの操作履歴',`<p class="hint">${my().role==='admin'?'全社員の直近100件':'自分に関する直近50件'}を表示します。</p>
 ${events.map(e=>`<div class="history-line"><b>${esc(labels[e.kind]||'アカウント変更')}</b><small>${name(e.actor)}${e.target&&e.actor!==e.target?' → '+name(e.target):''} ・ ${niceTime(e.at)}</small></div>`).join('')||empty('操作履歴はありません。')}`)
}
let incoming=null
function readLink(){
 const match=location.hash.match(/^#(activate|join|reset|work)=([a-f0-9]{32,64})$/i)
 if(!match)return
 const [,kind,code]=match
 // Keep credentials out of history, storage and HTTP request URLs.
 history.replaceState(null,'',location.pathname)
 incoming={kind,code}
}
readLink()
function followLink(){
 if(!incoming)return
 if(incoming.kind==='work'){
   const id=incoming.code
   incoming=null
   openItem(id)
 }else{
   dialog('ログイン中です',`<p>現在、${name(me())} さんでログインしています。${incoming.kind==='reset'?'パスワードを再設定する':'招待から登録する'}には、ログアウトしてください。</p>
   <div class="dialog-actions">${btn('今の画面に戻る','ignore-link')}${btn('ログアウトして続ける','follow-link','logout','primary')}</div>`)
 }
}
const importField=(id,title)=>`<div class="code-loader"><input type="file" id="${id}" accept=".txt,text/plain" hidden>${btn(title,'choose-code','doc','plain link',id)}<small role="status" id="code-status"></small></div>`
function signIn(view={},forgot=false,login=''){
 clearInterval(petState.timer)
 document.title='かんりくん ｜ ログイン'
 $('feedback').textContent=''
 $('shade').hidden=true
 clearDrafts()
 clearSources()
 Data.listen(null)
 if($('modal').open)hideDialog()
 revision++
 forgetUsage();db=null;filesToSend=[];formState=null;chatPicks=[];focusId='';teamQuery='';pickerDone=null
 $('rail').replaceChildren();$('rail').hidden=true
 $('bar').replaceChildren();$('bar').hidden=true
 $('root').className='signed-out'
 const first=!!view.setup,named=!first&&incoming?.kind==='activate'
 const join=first||named||incoming?.kind==='join'
 const reset=!first&&incoming?.kind==='reset',recover=reset||forgot
 const action=recover?'recover':join?'join':'login'
 const title=first?'管理者の初回登録':recover?'パスワードの再設定':join?'招待から登録':'ログイン'
 const notice=first?'公開時に保存した first-code.txt を選択するか、初回登録コードを入力してください。':
 reset?'本人確認済みの社員用リンクです。ご自身のIDと新しいパスワードを入力してください。':
 forgot?'本人用の復旧コードで再設定できます。コードを紛失した社員の方は、社内の管理者に再設定リンクを依頼してください。':
 named?'ご自身でログインIDとパスワードを決めてください。':
 join?'氏名を入力し、ご自身でログインIDとパスワードを決めてください。':''
 $('screen').innerHTML=`<section class="login card">
  <div class="login-top"><div class=brand><i>${I('check',22)}</i>かんりくん</div><div class="login-cat">${tabby()}</div></div>
  <form class="section ${first?'first-owner':''}" id="login-form" data-type="${action}">
   <h1>${title}</h1>
   ${notice?'<p class="hint">'+esc(notice)+'</p>':''}
   ${first?field('初回登録コード',input('code','初回登録コード','',true,'password','autocomplete="off" autocapitalize="none" spellcheck="false"'),true)+importField('initial-file','コードのファイルを選択'):''}
   ${join&&!named?`<div class="registration-person">${field('氏名',input('username','氏名','',true,'text','autocomplete="name"'),true)}${first?deptField():''}</div>`:''}
   ${loginField(join,login)}
   ${join?'<p id="id-terms" class="id-terms">ログインIDは参加時に一度だけ設定できます。登録後は変更できません。英字は小文字で登録されます。</p>':''}
   ${forgot&&!reset?field('復旧コード',input('code','復旧コード','',true,'password','autocomplete="off" autocapitalize="none" spellcheck="false"'),true)+importField('backup-file','復旧コードのファイルを選択'):''}
   ${pwField(recover?'新しいパスワード':'パスワード','pw',join||recover)}
   ${join||recover?repeatField():''}
   <p id=login-error class=warning role="alert" hidden></p>
   ${submit(recover?'パスワードを再設定':join?'登録して始める':'ログイン','lock','primary full')}
   ${action==='login'?btn('パスワードを忘れた方','forgot','','plain link full')+'<p class="login-note">初めての方は社内の管理者から届いた招待リンクを開いてください。</p>':''}
   ${!first&&action!=='login'?btn('ログイン画面へ戻る','cancel-join','','plain link full'):''}
  </form>
 </section>`
}
async function readCodeFile(inputFile){
 const file=inputFile.files[0]
 if(!file)return
 inputFile.value=''
 const backup=inputFile.id==='backup-file'
 const message='コードのファイルを確認してください。'
 Core.check(file.size<=1024,message)
 const code=(await file.text()).trim()
 Core.check(backup?/^(?:[0-9a-f]{4}-){7}[0-9a-f]{4}$/i.test(code):/^[a-zA-Z0-9_-]{32}$/.test(code),message)
 if(!inputFile.isConnected)return
 $('code').value=code
 $('code-status').textContent='読み込みました'
 $('login-error').hidden=true
}
function checkRepeat(){
 if($('repeatPw'))Core.check($v('repeatPw')===$v('pw'),'確認用のパスワードが一致しません。')
}
async function accountSubmit(form){
 const op=form.dataset.type
 switch(form.id){
  case 'login-form':{
    checkRepeat()
    const login=$v('loginId').trim()
    const payload={login,password:$v('pw')}
    if(op==='join')Object.assign(payload,{name:$v('username'),dept:$v('dept'),code:incoming&&incoming.kind!=='work'?incoming.code:$v('code')})
    if(op==='recover')Object.assign(payload,incoming?.kind==='reset'?{kind:'reset',code:incoming.code}:{kind:'backup',code:$v('code')})
    let data
    try{data=await Data.request(op,payload)}
    catch(e){
      if(op==='join'&&e.status===409&&$('loginId')){
        $('loginId').setAttribute('aria-invalid','true')
        $('loginId').setAttribute('aria-describedby','id-terms login-error')
        $('loginId').focus()
        $('loginId').select()
      }
      throw e
    }
    if(incoming?.kind!=='work')incoming=null
    if(op==='recover'){
      signIn({},false,login);showBackup(data.newBackup,true)
    }else{
      const backup=data.newBackup
      delete data.newBackup
      startView(data)
      if(backup)showBackup(backup)
    }
    break
  }
  case 'member-form':{
    const request=invitationRequest()
    const r=await Data.team(request)
    db=r.view;revision++;teamQuery=''
    go('team')
    shareLink(request.op==='addUser'?'activate':'join',r.invite,r.expiry)
    break
  }
  case 'reset-link-form':{
    Core.check($('identity-confirmed').checked,'ご本人の確認をお願いします。')
    const r=await Data.team({op:'reset',id:form.dataset.id,current:$v('oldpw')})
    db=r.view;revision++;paint(true)
    shareLink('reset',r.reset,r.expiry)
    break
  }
  case 'password-form':case 'backup-form':{
    checkRepeat()
    const info=await Data.request(form.id==='backup-form'?'backup':'password',{current:$v('oldpw'),password:$v('pw')})
    showBackup(info.newBackup)
    break
  }
 }
}
