// Only the authenticated administrator receives totals. Keep them out of activity
// events so that usage reads do not cause another round of refreshes.
let accountUsage=null,usageCheckAt=0,usageOwner=0,pendingUsage=null
const canManageUsage=()=>db&&my()?.role==='admin'
function forgetUsage(){
 accountUsage=null;usageCheckAt=0;usageOwner++;pendingUsage=null
}
function storageUnits(bytes){
 const i=bytes>=1e9?3:bytes>=1e6?2:bytes>=1e3?1:0
 return (bytes/1000**i).toLocaleString('ja-JP',{maximumFractionDigits:2})+' '+['B','KB','MB','GB'][i]
}
function warningText(u){
 if(!u?.level)return ''
 const storage=u.storage
 if(storage.level===100)return '添付の保存上限に達しました。新しい添付を停止しています。'
 const high=storage.level===u.level
 return (high?'添付の保存上限':'1日の通信・DBの目安またはDB容量')+'の'+u.level+'%に達しました。'
}
function usageAlert(){
 if(!canManageUsage()||!accountUsage?.level)return ''
 return `<button class="capacity-alert" data-act="usage" type=button>${I('alert',18)}<span>${esc(warningText(accountUsage))}</span>${I('right',16)}</button>`
}
function capacityPanel(u){
 const {actual,limits,storage,asOf,reset,job}=u
 const part=(label,value,cap,format=number=>number.toLocaleString('ja-JP'))=>{
   const p=cap?value*100/cap:100
   return `<div class=cap-line><div class=split><b>${label}</b><span>${format(value)} <small>/ ${format(cap)}</small></span></div>
   <div class="cap-track ${p>=90?'critical':p>=80?'caution':''}"><progress value="${Math.min(100,p)}" max=100 aria-label="${label}"></progress><span>${p>0&&p<0.1?'0.1%未満':Math.floor(p*10)/10+'%'}</span></div></div>`
 }
 return `<div class=capacity-body>
 <div class=split><small>${niceTime(asOf)} 取得</small>${btn('更新','usage-refresh','history','compact')}</div>
 ${u.level?`<p class=warning role=status>${esc(warningText(u))}</p>`:''}
 <section><h3>チーム全体の保存容量</h3>
 ${part('添付資料・画像',storage.used,storage.cap,storageUnits)}
 <p class=hint>残り ${storageUnits(Math.max(0,storage.cap-storage.used))}（1ファイル ${storageUnits(storage.maxFile)} まで）。添付は合計${storage.files.toLocaleString('ja-JP')}件です。${storage.stagedFiles?'このうち未確定の添付が'+storage.stagedFiles+'件（'+storageUnits(storage.stagedBytes)+'）あります。':''}</p>
 <p class=hint>ゴミ箱にある業務の添付も含みます。提出済みの資料は自動削除しません。未確定の添付は24時間後から順次整理します。</p>
 ${part('業務データベース',actual.dbBytes,limits.dbBytes,storageUnits)}</section>
 <section><h3>本日の利用目安</h3><p class=hint>毎朝9時（日本時間）にリセット。次回は${niceTime(reset)}です。</p>
 ${part('ログイン中の通信',actual.requests,limits.requests)}
 ${part('読み込んだ行',actual.readRows,limits.readRows)}
 ${part('書き込んだ行',actual.writtenRows,limits.writtenRows)}</section>
 <div class="job-check ${!job||asOf-job>15*60*1000?'uncertain':''}"><b>定期処理</b><span>${!job?'実行記録なし':niceTime(job)+' に完了'}</span></div>
 <p class=hint>定期処理では期限通知・繰り返し業務の作成・未確定ファイルの整理を行います。公開直後は初回実行まで時間がかかります。</p>
 <p class=hint>日次の数値は、このアプリのログイン中の通信と定期処理から集計した概算です。未ログイン時やページの画像、他のアプリ、集計中の通信は含みません。ストレージの月間請求量や正確な利用量はCloudflareの管理画面でご確認ください。</p>
 </div>`
}
function loadCapacity(force=false){
 if(!canManageUsage())return Promise.resolve(null)
 if(pendingUsage)return pendingUsage
 if(!force&&Date.now()-usageCheckAt<5*60*1000)return Promise.resolve(accountUsage)
 const stamp=usageOwner
 usageCheckAt=Date.now()
 pendingUsage=Data.request('usage').then(u=>{
   if(stamp!==usageOwner||!canManageUsage())return null
   const old=accountUsage?.level||0
   accountUsage=u
   if(old!==u.level){
     if($('capacity-hint'))$('capacity-hint').innerHTML=usageAlert()
     if($('capacity-notice'))$('capacity-notice').innerHTML=usageAlert()
     if(u.level>old)toast(warningText(u),7000)
     refreshNav()
   }
   return u
 }).finally(()=>{if(stamp===usageOwner)pendingUsage=null})
 return pendingUsage
}
function checkCapacity(force=false){
 if(canManageUsage()&&!document.hidden)loadCapacity(force).catch(()=>{})
}
async function showCapacity(){
 if(!canManageUsage())return
 dialog('容量・利用状況','<div id="capacity-details"><p class=hint>最新の利用状況を確認しています…</p></div>','notices')
 const el=$('capacity-details')
 try{
  const u=await loadCapacity(true)
  if(el&&el===$('capacity-details')&&canManageUsage()&&u)el.innerHTML=capacityPanel(u)
 }catch{
  if(el&&el===$('capacity-details'))el.innerHTML='<p class=warning>利用状況を取得できませんでした。</p>'+btn('再試行','usage-refresh','history')
 }
}
