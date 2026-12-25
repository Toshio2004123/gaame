// Read spreadsheets on-device. Only selected name / department pairs go to the team API.
const TeamRoster=(()=>{
 const maxRows=2000,maxBytes=5*1024*1024
 const tooMany='名簿は1回2,000名までです。複数に分けて取り込んでください。'
 const badBook='Excelファイルを読み取れません。保護を解除し、.xlsx またはCSVで保存し直してください。'
 const check=(valid,msg=badBook)=>{if(!valid)throw Error(msg)}
 const normalized=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase()
 const key=(name,dept)=>JSON.stringify([normalized(name),normalized(dept)])
 const unsafe=s=>/^[=+@-]/.test(s.normalize('NFKC').trim())||/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(s)
 const csv=rows=>rows.map(cells=>cells.map(v=>{
    const text=String(v??'')
    return '"'+(unsafe(text)?"'":'')+text.replaceAll('"','""')+'"'
 }).join(',')).join('\r\n')+'\r\n'
 function decode(bytes){
   try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
   catch{
     try{return new TextDecoder('shift_jis',{fatal:true}).decode(bytes)}
     catch{throw Error('文字コードを確認してください。UTF-8またはShift_JISのCSVに対応しています。')}
   }
 }
 function delimited(input){
   const text=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
   check(text.length<=maxBytes,'名簿を分けて取り込んでください。')
   const delimiter=text.trimStart().split('\n',1)[0].includes('\t')?'\t':','
   const rows=[]
   let cells=[],value='',quoted=false,closed=false,number=1,line=1
   const malformed=()=>`名簿の${number}行目の引用符を確認してください。`
   for(let i=0;i<=text.length;i++){
     const c=i<text.length?text[i]:'\n'
     if(c==='\n')line++
     if(quoted){
       if(c!=='"')value+=c
       else if(text[i+1]==='"'){value+='"';i++}
       else{quoted=false;closed=true}
       continue
     }
     if(c===delimiter||c==='\n'){
       cells.push(value.trim());value='';closed=false
       check(cells.length<=256,'列数が多すぎます。氏名と部署の列だけを選択してください。')
       if(c==='\n'){
         if(cells.some(Boolean))rows.push({number,cells})
         check(rows.length<=maxRows+1,tooMany)
         number=line;cells=[]
       }
     }else if(closed)check(c===' ',malformed())
     else if(c==='"'&&!value)quoted=true
     else value+=c
   }
   check(!quoted,malformed())
   return rows
 }
 function roster(records){
   check(records.length,'氏名と部署の入った名簿を指定してください。')
   const headers=Object.entries(records[0].cells).map(([i,s])=>[+i,normalized(s)])
   const nameCols=headers.filter(([,s])=>['氏名','名前','お名前','社員名','従業員名','メンバー名','姓名','name','fullname','employee','employeename'].includes(s))
   const deptCols=headers.filter(([,s])=>['部署','部署名','所属','所属部署','所属部門','部門','部門名','グループ','dept','department','team','group'].includes(s))
   const header=!!nameCols.length
   check(nameCols.length<=1&&deptCols.length<=1,'氏名と部署の列はそれぞれ1列にしてください。')
   if(!header){
     check(!deptCols.length&&!headers.some(([,s])=>['id','ログインid','pw','password','パスワード','社員番号','メール','email','メールアドレス','権限'].includes(s))&&records.every(r=>!Object.entries(r.cells).some(([i,v])=>+i>1&&v)),
       '1行目に「氏名」「部署」の見出しを入れるか、氏名・部署の2列だけを貼り付けてください。')
   }
   const nameCol=header?nameCols[0][0]:0,deptCol=header?deptCols[0]?.[0]:1
   const rows=records.slice(header?1:0).map(({number,cells})=>({number,name:(cells[nameCol]||'').trim(),dept:(cells[deptCol]||'').trim()})).filter(r=>r.name||r.dept)
   check(rows.length,'氏名のデータが見つかりません。見出しの下に社員を入力してください。')
   check(rows.length<=maxRows,tooMany)
   return rows
 }
 function review(rows,view){
   const seen=new Set(),registered=new Set(view.users.map(u=>key(u.name,u.dept)))
   const pending=new Set((view.invites||[]).filter(i=>i.name).map(i=>key(i.name,i.dept)))
   return rows.map(r=>{
     const identity=key(r.name,r.dept)
     const reason=!r.name?'氏名なし':[r.name,r.dept].some(unsafe)?'数式・制御文字':r.name.length>120||r.dept.length>120?'120文字超':
       registered.has(identity)?'登録済み':pending.has(identity)?'招待中':seen.has(identity)?'重複':''
     if(!reason)seen.add(identity)
     return {...r,reason}
   })
 }
 // Read only the XML parts required by the first visible worksheet. Cap both declared
 // and streamed output to guard against accidental large archives or malformed files.
 function zip(bytes){
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
   const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true)
   let end=bytes.length-22
   while(end>=Math.max(0,bytes.length-65557)&&u32(end)!==0x06054b50)end--
   check(end>=0&&u32(end)===0x06054b50&&u16(end+4)===0&&u16(end+6)===0)
   const count=u16(end+10)
   check(count>0&&count<=1024&&u16(end+8)===count)
   let at=u32(end+16),remaining=12*1024*1024
   const files=new Map(),utf8=new TextDecoder('utf-8',{fatal:true})
   for(let i=0;i<count;i++){
     check(at+46<=end&&u32(at)===0x02014b50)
     const size=u16(at+28),start=at+46
     const path=utf8.decode(bytes.subarray(start,start+size))
     check(!files.has(path))
     files.set(path,{flag:u16(at+8),method:u16(at+10),length:u32(at+20),output:u32(at+24),offset:u32(at+42),crc:u32(at+16)})
     at=start+size+u16(at+30)+u16(at+32)
     check(at<=end)
   }
   return async path=>{
     const f=files.get(path)
     check(f&&!(f.flag&1)&&[0,8].includes(f.method)&&u32(f.offset)===0x04034b50)
     const start=f.offset+30+u16(f.offset+26)+u16(f.offset+28)
     check(f.output>0&&f.output<=Math.min(remaining,6*1024*1024)&&start+f.length<=end)
     remaining-=f.output
     let data=bytes.subarray(start,start+f.length)
     if(f.method===8){
       let inflate
       try{inflate=new DecompressionStream('deflate-raw')}
       catch{throw Error('このブラウザではExcelの展開ができません。CSVか貼り付けをご利用ください。')}
       const reader=new Blob([data]).stream().pipeThrough(inflate).getReader()
       const result=new Uint8Array(f.output)
       let cursor=0
       for(;;){
         const {value,done}=await reader.read()
         if(done)break
         if(cursor+value.length>result.byteLength){await reader.cancel();throw Error(badBook)}
         result.set(value,cursor);cursor+=value.length
       }
       check(cursor===result.byteLength)
       data=result
     }
     check(data.byteLength===f.output)
     let crc=-1
     for(const b of data){
       crc^=b
       for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
     }
     check((~crc>>>0)===f.crc)
     const xml=utf8.decode(data)
     check(!/<!DOCTYPE|<!ENTITY/i.test(xml))
     return xml
   }
 }
 const elements=(el,tag)=>Array.from(el.getElementsByTagNameNS('*',tag))
 const textContent=el=>elements(el,'t').filter(t=>['si','r','is'].includes(t.parentNode.localName)).map(t=>t.textContent).join('')
 async function workbook(bytes){
   const read=zip(bytes)
   const xml=async path=>{
     const doc=new DOMParser().parseFromString(await read(path),'application/xml')
     check(!elements(doc,'parsererror').length)
     return doc
   }
   const sheet=elements(await xml('xl/workbook.xml'),'sheet').find(s=>!s.hasAttribute('state')||s.getAttribute('state')==='visible')
   check(sheet,'表示中のシートがありません。')
   const sheetId=Array.from(sheet.attributes).find(a=>a.localName==='id')?.value
   const relations=elements(await xml('xl/_rels/workbook.xml.rels'),'Relationship')
   const part=relation=>{
     check(relation&&relation.getAttribute('TargetMode')!=='External')
     const target=relation.getAttribute('Target')
     check(target&&/^(?:\/xl\/)?[\w./-]+\.xml$/.test(target)&&!target.includes('..')&&(!target.startsWith('/')||target.startsWith('/xl/')))
     return target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'')
   }
   const worksheet=relations.find(r=>r.getAttribute('Id')===sheetId&&r.getAttribute('Type')?.endsWith('/worksheet'))
   const stringRef=relations.find(r=>r.getAttribute('Type')?.endsWith('/sharedStrings'))
   const strings=stringRef?elements(await xml(part(stringRef)),'si').map(textContent):[]
   const data=elements(await xml(part(worksheet)),'sheetData')[0]
   check(data)
   const records=[]
   let n=0
   for(const r of elements(data,'row')){
     n++
     if(['1','true'].includes(r.getAttribute('hidden')))continue
     const cells=Object.create(null)
     let next=0
     for(const cell of elements(r,'c')){
       const ref=cell.getAttribute('r')
       if(ref){
         const code=ref.match(/^([A-Z]{1,3})\d+$/i)
         check(code)
         next=[...code[1].toUpperCase()].reduce((i,c)=>i*26+c.charCodeAt(0)-64,0)-1
       }
       const col=next++
       check(col<16384)
       const kind=cell.getAttribute('t')
       let v=elements(cell,'v')[0]?.textContent||''
       if(elements(cell,'f').length||kind==='e')v='=数式またはエラー'
       else if(kind==='s'){
         check(/^\d+$/.test(v)&&Number(v)<strings.length)
         v=strings[Number(v)]
       }else if(kind==='inlineStr')v=textContent(cell)
       if(v.trim())cells[col]=v.trim()
     }
     if(Object.keys(cells).length)records.push({number:Number(r.getAttribute('r'))||n,cells})
     check(records.length<=maxRows+1,tooMany)
   }
   return records
 }
 async function file(f){
   check(f&&/\.(xlsx|csv|tsv)$/i.test(f.name),'Excel（.xlsx）またはCSVを指定してください。')
   check(f.size<=maxBytes,'ファイルは5 MBまでです。名簿を分けてください。')
   const bytes=new Uint8Array(await f.arrayBuffer())
   if(!/\.xlsx$/i.test(f.name))return roster(delimited(decode(bytes)))
   let records
   try{records=await workbook(bytes)}
   catch(e){throw Error(/[\u3040-\u9fff]/.test(e.message)?e.message:badBook)}
   return roster(records)
 }
 return {file,delimited,roster,review,csv,decode,zip,workbook}
})()
const EmployeeImport=(()=>{
 // Modal-scoped state. Links never enter the workspace snapshot or browser storage.
 const sessions=new WeakMap()
 const permission=()=>Core.check(db&&my()?.role==='admin','管理者だけが操作できます。')
 const active=(form,uid)=>form.isConnected&&db?.me===uid&&my()?.role==='admin'
 const pending=row=>row&&row.expiry>Date.now()&&db.invites?.some(i=>i.ref===row.ref)
 const url=row=>location.origin+'/#activate='+row.invite
 function saveCsv(filename,rows){
   const download=URL.createObjectURL(new Blob(['\ufeff',TeamRoster.csv(rows)],{type:'text/csv;charset=utf-8'}))
   const a=document.createElement('a')
   a.href=download;a.download=filename;a.click()
   setTimeout(()=>URL.revokeObjectURL(download),2500)
 }
 function open(rows=[]){
   const edit=rows.length?['氏名,部署',...rows.map(row=>[row.name,row.dept].map(s=>'"'+s.replaceAll('"','""')+'"').join(','))].join('\n'):''
   dialog('社員を一括招待',`<form id="bulk-import">
    <p>氏名と部署から、一般社員用の招待リンクを1人ずつ発行します。ログインIDとパスワードは参加者本人が設定します。</p>
    <div class="bulk-upload">
     ${I('doc',28)}
     <div><h3>Excel・CSVの名簿を選択</h3><small>Excelは最初の表示シートを使用します。非表示の行は除きます。</small></div>
     ${btn('ファイルを選択','bulk-file','folder')}
     <input type="file" id="bulk-file-input" accept=".xlsx,.csv,.tsv" hidden>
    </div>
    <div class="bulk-meta"><small>.xlsx / CSV（UTF-8・Shift_JIS）　5 MB・2,000名まで</small>${btn('CSVひな形','bulk-template','download','plain link')}</div>
    ${field('または、氏名・部署の順に貼り付け',area('bulk-text','氏名と部署を貼り付け',edit,5,'氏名,部署\n山田 花子,営業部\n鈴木 一郎,総務部'))}
    <p class="hint">氏名は必須です。部署は空欄でも構いません。列が多い場合は1行目に「氏名」「部署」の見出しを入れてください。</p>
    <p class="bulk-notice">${I('lock',18)}<span>ファイルはこの端末で読み取ります。確認後に選択した氏名と部署だけを送信します。メールは自動送信されません。</span></p>
    <div class="dialog-actions">${btn('キャンセル','close')}${submit('貼り付けた内容を確認','right')}</div>
   </form>`,'large bulk-dialog')
   const f=$('bulk-file-input')
   f.addEventListener('change',()=>{
     const source=f.files[0]
     f.value=''
     if(!source)return
     lock(async()=>{
       const uid=me()
       const rows=await TeamRoster.file(source)
       if(active(f,uid))preview(rows)
     })
   })
 }
 function preview(data){
   const rows=TeamRoster.review(data,db)
   const valid=rows.filter(r=>!r.reason).length
   dialog('招待する社員を確認',`<form id="bulk-preview">
    <div class="bulk-meta"><p><b>${rows.length}名を読み込みました</b>　対象外 ${rows.length-valid}名</p>
    <label class="check"><input type="checkbox" id="bulk-all" ${valid?'checked':'disabled'}>全選択</label></div>
    <p class="hint">同じ氏名・部署で登録済み、招待中、重複している行や、入力に不備のある行を除きます。同姓同名の社員は個別に招待できます。</p>
    <div class="bulk-grid"><table><thead><tr><th>行</th><th>氏名</th><th>部署</th><th>招待</th></tr></thead>
    <tbody>${rows.map((r,i)=>`<tr${r.reason?' class="bulk-skip"':''}><td>${r.number}</td><td>${esc(r.name||'―')}</td><td>${esc(r.dept||'―')}</td>
    <td>${r.reason?esc(r.reason):`<input type="checkbox" name="batch" value="${i}" aria-label="${esc(r.name)}を招待" checked>`}</td></tr>`).join('')}</tbody></table></div>
    <p class="bulk-notice">${I('chain',18)}<span>選択した社員に48時間有効のリンクを1人1件発行します。自動送信されません。発行後に各本人へ個別にお渡しください。</span></p>
    <div class="dialog-actions">${btn('戻って編集','bulk-edit')}${submit('招待リンクを発行','chain','primary','id="bulk-issue"')}</div>
    <p role="status" id="bulk-progress" class="hint"></p>
   </form>`,'large bulk-dialog')
   const form=$('bulk-preview'),all=$('bulk-all'),issue=$('bulk-issue')
   sessions.set(form,rows)
   const update=()=>{
     const count=els('input[name=batch]:checked',form).length
     all.indeterminate=!!count&&count<valid
     all.checked=valid>0&&count===valid
     issue.disabled=!count
     issue.textContent=count+'名の招待リンクを発行'
   }
   form.addEventListener('change',e=>{
      if(e.target===all)for(const box of els('input[name=batch]',form))box.checked=all.checked
      update()
   })
   update()
 }
 async function issue(form){
   const data=sessions.get(form)
   const selected=els('input[name=batch]:checked',form).map(box=>data[Number(box.value)])
   Core.check(selected.length,'招待する社員を選択してください。')
   const uid=me(),links=[]
   let done=0,err=''
   for(const box of els('input,button',form))box.disabled=true
   while(done<selected.length&&active(form,uid)){
     $('bulk-progress').textContent=`発行中　${done} / ${selected.length}名　画面を閉じずにお待ちください。`
     const batch=selected.slice(done,done+100).map(({name,dept})=>({name,dept}))
     try{
       const response=await Data.team({op:'batchInvite',rows:batch})
       if(!active(form,uid))break
       db=response.view;revision++
       for(const ticket of response.issued)links.push({...batch[ticket.index],...ticket})
       done+=batch.length
     }catch(e){err=cleanError(e);break}
   }
   if(!active(form,uid)){
     if(db?.me===uid)toast('ユーザー管理で招待の発行状況を確認してください。')
     return
   }
   teamQuery='';paint(true)
   results(links,done-links.length,err,selected.length-done)
 }
 function results(rows,skipped,error,unknown){
   dialog('一括招待の結果',`<div id="bulk-results">
    <h3>${rows.length}名のリンクを発行しました</h3>
    ${skipped?`<p class="hint">他の操作で登録・招待済みの${skipped}名は除きました。</p>`:''}
    ${error?`<p class="warning">${esc(error)} ${unknown}名の発行が未確認です。「登録待ち」を確認してから、未発行分を再度取り込んでください。</p>`:''}
    ${rows.length?`<p class="bulk-notice">${I('lock',18)}<span><b>メールは送信していません。</b> リンクは本人だけに共有してください。この画面を閉じると再表示できません。紛失した場合は「登録待ち」から再発行できます。</span></p>
    <div class="bulk-grid"><table><thead><tr><th>社員</th><th>有効期限</th><th>招待リンク</th></tr></thead><tbody>
    ${rows.map((r,i)=>`<tr><td>${esc(r.name)}<small>${esc(r.dept||'―')}</small></td>
    <td>${md(r.expiry)} ${localTime(r.expiry)}</td><td id="bulk-link-${i}"><div class="bulk-controls">${btn('コピー','bulk-copy','chain','compact',String(i))}${btn('取消','bulk-cancel','','plain danger',String(i))}</div></td></tr>`).join('')}</tbody></table></div>
    <p id="bulk-message" class="hint" role="status"></p>
    <div id="bulk-export-zone">${btn('招待リンク一覧をCSV保存','bulk-export','download','compact')}</div>`:''}
    <div class="dialog-actions">${btn('閉じる','close','check','primary')}</div></div>`,'large bulk-dialog')
   sessions.set($('bulk-results'),rows)
 }
 function reissue(ref){
    const old=db.invites.find(i=>i.ref===ref)
    Core.check(old,'登録待ちの招待を確認してください。')
    const admin=old.role==='admin'
    dialog('招待リンクを再発行',`<form id="bulk-reinvite" data-ref="${esc(ref)}">
      <p><b>${esc(old.name||'氏名を本人が入力')}</b>　${esc(old.dept||'部署未設定')} ・ ${admin?'管理者':'一般社員'}</p>
      <p class="hint">以前のリンクは無効になります。新しい招待は48時間有効で、本人がログインIDとパスワードを設定します。メールは自動送信されません。</p>
      ${admin?currentField():''}
      <div class="dialog-actions">${btn('キャンセル','close')}${submit('再発行する','chain')}</div></form>`)
 }
 async function submitForm(form){
   permission()
   if(form.id==='bulk-import')preview(TeamRoster.roster(TeamRoster.delimited($v('bulk-text'))))
   if(form.id==='bulk-preview')await issue(form)
   if(form.id==='bulk-reinvite'){
     const uid=me()
     const response=await Data.team({op:'reinvite',ref:form.dataset.ref,current:$v('oldpw')})
     if(!active(form,uid))return
     db=response.view;revision++;paint(true)
     shareLink(response.named?'activate':'join',response.invite,response.expiry)
   }
 }
 async function action(act,id,b){
   permission()
   if(act==='bulk-invite')return open()
   if(act==='reinvite')return reissue(id)
   if(act==='bulk-file')return $('bulk-file-input').click()
   if(act==='bulk-template')return saveCsv('kanrikun-members.csv',[['氏名','部署']])
   if(act==='bulk-edit')return open(sessions.get($('bulk-preview')))
   const form=$('bulk-results'),rows=sessions.get(form)
   if(!rows)return
   const message=$('bulk-message')
   if(act==='bulk-export'){
     $('bulk-export-zone').innerHTML=`<p class="warning">全員の個別リンクを含みます。管理者専用の場所に保存し、配布後はファイルを削除してください。</p>
     <div class="bulk-controls">${btn('一覧を保存','bulk-download','download','compact')}${btn('やめる','bulk-dismiss','','plain link')}</div>`
     return
   }
   if(act==='bulk-download'||act==='bulk-dismiss'){
     if(act==='bulk-download'){
       const available=rows.filter(pending)
       Core.check(available.length,'発行済みの有効なリンクがありません。')
       saveCsv('kanrikun-invites-'+today()+'.csv',[['氏名','部署','招待リンク','有効期限（日本時間）'],...available.map(r=>[r.name,r.dept,url(r),Core.jst(r.expiry).replace('T',' ')])])
       message.textContent=`${available.length}名のリンクの保存先を確認してください。`
     }
     $('bulk-export-zone').innerHTML=btn('招待リンク一覧をCSV保存','bulk-export','download','compact')
     return
   }
   const row=rows[Number(id)]
   Core.check(pending(row),'登録済み、期限切れ、または無効な招待です。')
   const cell=$('bulk-link-'+Number(id))
   if(act==='bulk-copy'){
     try{
       await navigator.clipboard.writeText(url(row))
       b.textContent='コピー済み'
       message.textContent=row.name+' さんのリンクをコピーしました。'
     }catch{
       cell.querySelector('input')?.remove()
       cell.insertAdjacentHTML('beforeend',input('bulk-url-'+id,'招待リンク',url(row),false,'text','readonly autocomplete="off"'))
       cell.querySelector('input').select()
       message.textContent='選択したリンクをコピーしてください。'
     }
   }
   if(act==='bulk-cancel'){
     cell.innerHTML=`<div class="bulk-controls">${btn('取消を確定','bulk-confirm','','compact danger',id)}${btn('戻る','bulk-back','','plain link',id)}</div>`
   }
   if(act==='bulk-back')cell.innerHTML=`<div class="bulk-controls">${btn('コピー','bulk-copy','chain','compact',id)}${btn('取消','bulk-cancel','','plain danger',id)}</div>`
   if(act==='bulk-confirm'){
     const uid=me()
     const response=await Data.team({op:'cancelInvite',ref:row.ref})
     if(!active(form,uid))return
     db=response;revision++;paint(true)
     cell.textContent='取消済み'
     message.textContent=row.name+' さんのリンクを無効にしました。'
     rows[Number(id)]=null
   }
 }
 return {action,submitForm}
})()
const doImportAction=(act,id,b)=>act==='bulk-confirm'?lock(()=>EmployeeImport.action(act,id,b)):EmployeeImport.action(act,id,b)
const submitImport=form=>EmployeeImport.submitForm(form)
