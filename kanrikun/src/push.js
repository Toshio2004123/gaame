// The website never requests notification permission on page load.
let pushWorking=false
function pushSupported(){
 return window.isSecureContext&&'serviceWorker' in navigator&&'Notification' in window&&'PushManager' in window
}
function pushInstructions(){
 const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 if(ios&&!navigator.standalone&&!window.matchMedia('(display-mode: standalone)').matches){
   return 'iPhone・iPadでは、Safariの共有メニューから「ホーム画面に追加」して、追加したアイコンから開いてください。iOS・iPadOS 16.4以降が必要です。'
 }
 if(!pushSupported())return 'この環境では端末通知を利用できません。対応ブラウザの通常の画面から開いてください。'
 if(Notification.permission==='denied')return '通知がブロックされています。ブラウザまたは端末の設定で、このサイトの通知を許可してください。'
 return ''
}
async function pushSubscription(){
 const registration=await navigator.serviceWorker.getRegistration('/')
 return registration?.pushManager.getSubscription()||null
}
function decodePushKey(key){
 const data=atob(key.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(key.length/4)*4,'='))
 return Uint8Array.from(data,c=>c.charCodeAt(0))
}
async function pushPermission(){
 if(Notification.permission==='granted')return
 const response=await Notification.requestPermission()
 if(response!=='granted')throw new Error('通知はオフのままです。利用する場合はこのサイトの通知を許可してください。')
}
async function pushConnect(uid){
 await pushPermission()
 const checkSession=()=>{if(!db||me()!==uid)throw new Error('ログイン状態が変わりました。')}
 checkSession()
 const {key}=await Data.request('push',{op:'key'})
 const applicationServerKey=decodePushKey(key)
 await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'})
 let timer
 const registration=await Promise.race([
   navigator.serviceWorker.ready,
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('通知の準備に時間がかかっています。もう一度お試しください。')),12000)})
 ]).finally(()=>clearTimeout(timer))
 let sub=await registration.pushManager.getSubscription()
 if(sub){
   const current=new Uint8Array(sub.options.applicationServerKey||[])
   if(current.length!==applicationServerKey.length||current.some((v,i)=>v!==applicationServerKey[i])){
     await sub.unsubscribe()
     sub=null
   }
 }
 const enable=async()=>{
   checkSession()
   if(!sub)sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey})
   checkSession()
   await Data.request('push',{op:'on',endpoint:sub.endpoint,key})
 }
 const reused=!!sub
 try{await enable()}catch(e){
   if(!reused||e.status!==409)throw e
   // A browser can keep an old subscription after the login cookie was cleared.
   // Replace its endpoint locally instead of transferring another session's row.
   checkSession()
   await sub.unsubscribe()
   sub=null
   await enable()
 }
}
async function pushDisconnect(){
 // Server revocation takes effect even if local subscription cleanup fails.
 await Data.request('push',{op:'off'})
 if(pushSupported()){
   try{await (await pushSubscription())?.unsubscribe()}catch{}
 }
}
async function pushDialog(note=''){
 const uid=me(),hint=pushInstructions()
 dialog('端末への通知',`<div id="push-panel">
 <p>依頼や確認などの新しいお知らせを、このブラウザから受け取れます。通知には業務名・氏名・本文を表示しません。</p>
 <div class="hint-info" id="push-state" role="status">設定を確認しています…</div>
 <p class="hint">ログイン中はサイトを閉じていても通知を受け取れます。ログアウト、ログイン期限の終了、パスワード変更の後は再度オンにしてください。</p>
 <p class="hint">公開版では5分ごとの定期処理でも期限を確認します。通信状況などで配信が遅れる場合があります。サイト内の「お知らせ」もご確認ください。</p>
 <div id="push-actions" class="dialog-actions"></div></div>`)
 const panel=$('push-panel')
 const sub=!hint&&pushSupported()?await pushSubscription():null
 if(!db||me()!==uid||!panel.isConnected)return
 const state=await Data.request('push',{op:'status',endpoint:sub?.endpoint||''})
 if(!panel.isConnected||!db||me()!==uid)return
 const on=state.enabled&&!hint&&Notification.permission==='granted'
 const status=on?'オン　'+niceTime(state.until)+'まで':'オフ'
 const issue=hint||(!on&&state.registered?'このブラウザで通知を受け取るには、登録し直してください。':state.problem?'直近の送信に失敗しました。時間をおいて再試行します。':'')
 $('push-state').innerHTML=`<b class="row">${I('bell',18)}${esc(status)}</b>${note?`<p>${esc(note)}</p>`:''}${issue?`<p>${esc(issue)}</p>`:''}`
 const actions=[btn('閉じる','close')]
 if(state.registered)actions.push(btn('オフにする','push-off','','danger'))
 if(!hint)actions.push(on?btn('テスト通知を送る','push-test','bell','primary'):btn('この端末でオンにする','push-on','bell','primary'))
 $('push-actions').innerHTML=actions.join('')
}
async function doPushAction(act){
 if(pushWorking||!db)return
 pushWorking=true
 const uid=me(),panel=$('push-panel')
 if(panel)for(const b of panel.querySelectorAll('[data-act^="push-"]'))b.disabled=true
 try{
   if(act==='push-settings')return await pushDialog()
   if(!panel)return
   let note=''
   if(act==='push-on'){
     await pushConnect(uid)
     note='この端末の通知をオンにしました。'
   }else if(act==='push-off'){
     await pushDisconnect()
     note='この端末の通知をオフにしました。'
   }else if(act==='push-test'){
     const sub=await pushSubscription()
     await Data.request('push',{op:'test',endpoint:sub?.endpoint||''})
     note='通知サービスに送信しました。届かないときは、端末の通知設定や集中モードを確認してください。'
   }else return
   if(db&&me()===uid&&panel.isConnected)await pushDialog(note)
 }catch(e){
   if(!$('push-panel')||!db||me()!==uid)return
   if($('push-actions')&&!$('push-actions').children.length){
     $('push-state').textContent='設定を確認できませんでした。'
     $('push-actions').innerHTML=btn('もう一度確認','push-settings','history')
   }
   if(e.name==='NotAllowedError')throw new Error('通知の利用が許可されていません。ブラウザのサイト設定を確認してください。')
   if(e.name!=='Error')throw new Error('端末通知を設定できませんでした。通信環境とブラウザの通知設定をご確認ください。')
   throw e
 }finally{
   if(panel?.isConnected)for(const b of panel.querySelectorAll('[data-act^="push-"]'))b.disabled=false
   pushWorking=false
 }
}
if(typeof navigator!=='undefined'&&'serviceWorker' in navigator){
 navigator.serviceWorker.addEventListener('message',async({data})=>{
   if(data?.type!=='open-notifications'||!db)return
   const uid=me()
   await reload()
   if(db&&me()===uid&&!busy&&!$('modal').open)notificationBox()
 })
}
