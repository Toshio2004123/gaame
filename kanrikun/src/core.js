// All authorization and workflow rules live here. Both adapters use the same engine.
const Core=(()=>{
  const dateFmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
  const hour=3600000,day=24*hour
  const jst=ts=>dateFmt.format(ts).replace(' ','T').slice(0,16)
  const clock=s=>Date.parse(s+'+09:00')
  const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('')
  const clean=s=>typeof s==='string'?s.trim():''
  const unique=v=>[...new Set(Array.isArray(v)?v.filter(s=>typeof s==='string'&&s):[])]
  const check=(condition,message)=>{if(!condition)throw new Error(message)}
  const choice=(value,list,def)=>list.includes(value)?value:def
  const get=(db,key)=>db.items.find(i=>i.id===key)
  const user=(db,uid)=>db.users.find(u=>u.id===uid)
  const task=i=>['task','sub'].includes(i.kind)
  const kids=(db,i)=>db.items.filter(k=>k.parent===i.id&&!k.deleted)
  const kindNames={project:'PJ',phase:'工程',task:'業務',sub:'子業務'}
  const labels={idle:'未着手',active:'進行中',review:'確認待ち',fix:'差し戻し',done:'完了',hold:'保留',cancel:'中止'}
  const events={consult:'相談・判断待ち',resolve:'相談解決',handover:'引き継ぎ',series:'繰り返し設定',created:'作成',start:'着手',report:'進捗報告',comment:'コメント',submit:'成果物提出',complete:'完了報告',resubmit:'再提出',approve:'承認',return:'差し戻し',edit:'変更',restore:'復元',hold:'保留',resume:'再開',cancel:'中止',auto:'自動完了'}
  const init=()=>({version:1,users:[],items:[],notices:[]})
  function member(name,role='member',dept='',uid=id()){
    return {id:uid,name,dept,role,active:true,cat:'walk',read:[],seen:{},dismissed:[]}
  }
  function ancestors(db,item){
    let out=[]
    while(item?.parent&&out.length<4){
      item=get(db,item.parent)
      if(!item)break
      out.unshift(item)
    }
    return out
  }
  function permits(x,u){
    if(!x||!u?.active||x.exclude.includes(u.id))return false
    return x.access==='all'||x.by===u.id||x.allow.includes(u.id)||(x.access==='group'&&x.groups.includes(u.dept)&&!!u.dept)
  }
  function canRead(db,item,u,trash=false){
    if(!permits(item,u)||(!trash&&item.deleted))return false
    return !item.parent||canRead(db,get(db,item.parent),u)
  }
  function canEdit(db,item,u,trash=false){
    if(!canRead(db,item,u,trash))return false
    let pj=[...ancestors(db,item),item].find(p=>p.kind==='project')
    return u.role==='admin'||item.by===u.id||pj?.owner===u.id
  }
  function status(db,i){
    if(i.flag)return i.flag
    if(i.autoDone)return 'done'
    if(!task(i)||isAuto(db,i)){
      const a=kids(db,i).filter(k=>k.flag!=='cancel').map(k=>status(db,k))
      return a.length&&a.every(s=>s==='done')?'done':a.some(s=>s!=='idle')?'active':'idle'
    }
    const states=i.parts.map(w=>w.state)
    if(states.every(s=>s==='done'))return 'done'
    if(states.includes('fix'))return 'fix'
    if(states.includes('review'))return 'review'
    if(states.some(s=>s!=='idle'))return 'active'
    return 'idle'
  }
  function blocked(db,i){
    return [i,...ancestors(db,i)].some(a=>a.flag||a.deleted)
  }
  function liveChildren(db,i){return kids(db,i).filter(k=>k.flag!=='cancel')}
  function isAuto(db,i){return i.kind==='task'&&i.parentMode==='auto'&&liveChildren(db,i).length>0}
  function ready(db,i){return !isAuto(db,i)&&liveChildren(db,i).every(k=>status(db,k)==='done')}
  const units=(db,items=db.items)=>items.filter(i=>task(i)&&!i.deleted&&i.flag!=='cancel'&&!ancestors(db,i).some(x=>x.flag==='cancel'||x.deleted)&&!isAuto(db,i))
  function progress(db,items=db.items,person=''){
    const all=units(db,items).filter(i=>!person||i.assignees.includes(person))
    const done=all.filter(i=>{
      const parts=person&&i.mode==='each'?i.parts.filter(p=>p.key===person):i.parts
      return parts.length&&parts.every(p=>p.state==='done')
    }).length
    const percent=all.length?(done===all.length?100:Math.min(99,Math.round(done*100/all.length))):null
    return {total:all.length,done,percent}
  }
  function nextDeadline(i){
    const deadlines=i.parts.filter(p=>p.state!=='done').map(p=>p.state==='review'?p.reviewDue:(p.due||i.due)).filter(Boolean)
    return deadlines.length?Math.min(...deadlines):i.due
  }
  function pickPart(i,uid){
    return i.parts.find(w=>w.people.includes(uid)&&w.state!=='done'&&w.state!=='review')
  }
  function reviews(i,uid){return i.parts.filter(w=>w.state==='review'&&w.reviewers.includes(uid))}
  function event(i,actor,type,info,now){
    const e={id:id(),by:actor.id,type,at:now,text:'',notes:'',files:[],mentions:[],cc:[],...info}
    i.timeline.push(e)
    i.updated=now
    i.version=(i.version||0)+1
    return e
  }
  function notify(db,i,e,ids,message,kind='info'){
    for(const uid of unique(ids)){
      if(uid===e.by||!canRead(db,i,user(db,uid)))continue
      db.notices.push({id:id(),uid,item:i.id,at:e.at,by:e.by,message,kind,ref:e.id})
    }
  }
  function schedule(db,u,now){
    const entries=[]
    for(const item of db.items){
      if(!canRead(db,item,u)||!task(item)||blocked(db,item))continue
      if(item.consult){
        const notices=typeof socialSchedule==='function'?socialSchedule:require('./social.js').socialSchedule
        entries.push(...notices(item,u.id,now))
      }
      if(isAuto(db,item))continue
      const pj=ancestors(db,item).find(p=>p.kind==='project')
      const leader=pj?.owner||item.by
      for(const w of item.parts){
        if(w.state==='done')continue
        const review=w.state==='review'
        const people=review?w.reviewers:w.people
        const due=review?w.reviewDue:w.due||item.due
        const since=Math.max(w.assigned||item.created,review?w.reviewSet||0:0)
        const title=review?'確認期限':w.state==='fix'?'再提出期限':'提出期限'
        if(!due)continue
        const push=(at,label,kind)=>{
          const key=['due',item.id,w.key,due,at,kind,w.sub||''].join('-')
          entries.push({id:key,uid:u.id,item:item.id,at,message:label,kind})
        }
        if(people.includes(u.id)){
          for(const [h,l] of [[72,'3日'],[24,'1日'],[6,'6時間']]){
            const when=due-h*hour
            if(when>=since&&when<=now)push(when,title+'まであと'+l,'reminder')
          }
        }
        // JST 09:00 coincides with 00:00 UTC. Materialize only the latest overdue reminder.
        const daily=Math.floor(now/day)*day
        if(daily>=since&&daily>due&&people.includes(u.id))push(daily,title+'を過ぎています','overdue')
        const escalate=Math.ceil(Math.max(since,due+72*hour)/day)*day
        if(escalate<=now&&leader===u.id&&!people.includes(u.id))push(escalate,'担当者の'+title+'が3日以上超過しました','escalate')
      }
    }
    return entries
  }
  function snapshot(db,uid,now=Date.now()){
    const u=user(db,uid);check(u?.active,'ログインし直してください。')
    const items=[],trash=[],assigned=[]
    let hidden=false
    for(const i of db.items){
      if(i.deleted){
        if(canEdit(db,i,u,true))trash.push({id:i.id,title:i.title,kind:i.kind,deleted:i.deleted})
        continue
      }
      if(ancestors(db,i).some(x=>x.deleted))continue
      if(!canRead(db,i,u)){hidden=true;continue}
      const view=structuredClone(i)
      // Subscribers receive only the events, attachments and receipts they may see.
      view.canEdit=canEdit(db,i,u)
      for(const w of view.parts){
        const source=deputyFor(db,i,w,uid,now)
        if(!source)continue
        w.deputyFor=source
        w.reviewers.push(uid)
        const d=user(db,source).deputy
        assigned.push({id:['deputy',w.sub,source,d.start].join('-'),uid,item:i.id,by:source,at:Math.max(d.start,w.reviewSet||0),message:'代理確認の依頼があります',kind:'review'})
      }
      view.unread=i.timeline.filter(e=>e.by!==uid&&e.at>(u.seen[i.id]||0)).length
      for(const e of view.timeline) e.read=db.users.filter(p=>p.id!==e.by&&canRead(db,i,p)&&(p.seen[i.id]||0)>=e.at).length
      items.push(view)
    }
    // Derive parent state and reminders exclusively from the user's projection.
    // A private child's transition must never update an otherwise visible parent.
    const projection={items,users:db.users}
    for(const i of items)if(i.kind==='task')i.autoDone=autoComplete(projection,i)
    const visible=new Set(items.map(i=>i.id))
    const notifications=db.notices.filter(n=>n.uid===uid&&visible.has(n.item)).concat(schedule(projection,u,now),assigned)
      .map(n=>({...n,read:u.read.includes(n.id)})).sort((a,b)=>b.at-a.at)
    const users=db.users.map(({id,name,role,active,dept})=>({id,name,role,active,dept}))
    return {me:uid,cat:u.cat,catGear:u.catGear||'auto',users,items,trash,notifications,hidden,
      templates:(u.templates||[]).filter(id=>visible.has(id)),deputy:u.deputy||null}
  }
  function checkPeople(db,list){
    for(const uid of list)check(user(db,uid)?.active,'利用できないメンバーが含まれています。')
  }
  function checkAccess(db,i,ids){
    checkPeople(db,ids)
    for(const uid of unique(ids))check(canRead(db,i,user(db,uid)),'公開範囲外の担当者・確認者・CCがいます。親の公開範囲も確認してください。')
  }
  function timeValue(t){
    if(!t)return 0
    check(typeof t==='number'&&Number.isSafeInteger(t)&&t>0&&t<253402300800000,'日時を確認してください。')
    return t
  }
  function parseItem(db,actor,a,old,now){
    const kind=old?.kind||a.kind
    check(Object.hasOwn(kindNames,kind),'業務の種類を指定してください。')
    const parent=old?old.parent:clean(a.parent)
    if(parent){
      const p=get(db,parent)
      check(canRead(db,p,actor)&&!blocked(db,p),'親項目を利用できません。')
      check(({phase:'project',task:'phase',sub:'task'})[kind]===p.kind,'親項目の種類が違います。')
      if(!old&&task(p))check(status(db,p)!=='done'&&p.parts.every(w=>!w.sub),'提出後の親業務には子業務を追加できません。')
    }else check(kind==='task'||kind==='project','親項目を指定してください。')
    const i={id:old?.id||id(),kind,parent,title:clean(a.title),body:clean(a.body),notes:clean(a.notes),
      by:old?.by||actor.id,owner:clean(a.owner)||old?.owner||actor.id,created:old?.created||now,updated:now,flag:old?.flag||'',version:old?.version||0,
      due:timeValue(a.due),start:timeValue(a.start),reviewDue:timeValue(a.reviewDue),
      assignees:unique(a.assignees),reviewers:unique(a.reviewers),cc:unique(a.cc),
      required:a.required!==false,priority:choice(a.priority,['低','通常','高','緊急'],'通常'),
      mode:choice(a.mode,['any','each','lead'],'any'),lead:clean(a.lead),
      parentMode:choice(a.parentMode,['auto','manual'],'auto'),
      access:choice(a.access,['all','people','group','self'],'people'),
      groups:unique(a.groups),exclude:unique(a.exclude),allow:unique(a.allow),
      timeline:old?.timeline||[],parts:old?.parts||[],autoDone:old?.autoDone||false}
    check(i.title,'件名を入力してください。')
    if(task(i)){
      const estimate=a.estimate??old?.estimate??0
      check(typeof estimate==='number'&&Number.isFinite(estimate)&&estimate>=0&&estimate<=1000000,'想定工数を時間単位で入力してください。')
      i.estimate=Math.round(estimate*100)/100
      i.consult=old?.consult||null
    }
    if(i.kind==='task'){
      i.repeat=old?.repeat||null
      if(a.repeatFreq!==undefined&&(a.repeatFreq!==(old?.repeat?.freq||'')||(a.repeatUntil||0)!==(old?.repeat?.until||0))){
        check(actor.id===i.by,'繰り返しを設定できるのは作成者だけです。')
        i.repeat=a.repeatFreq?newRule(a.repeatFreq,timeValue(a.repeatUntil),now):null
      }
    }
    if(i.access==='self'){i.allow=[];i.groups=[]}
    if(i.access==='people')i.groups=[]
    if(!task(i)){i.required=false;i.lead='';i.reviewers=[]}
    if(task(i)){
      check(i.assignees.length&&i.reviewers.length,'担当者と確認者を指定してください。')
      check(i.due,'提出期限を入力してください。')
      if(i.mode==='lead')check(i.assignees.includes(i.lead),'代表者は担当者から選んでください。')
      if(i.mode!=='lead')i.lead=''
    }
    check(!i.start||!i.due||i.start<=i.due,'開始日は期限より前に設定してください。')
    check(!i.reviewDue||!i.due||i.reviewDue>=i.due,'確認期限は提出期限以降にしてください。')
    i.cc=i.cc.filter(x=>!i.assignees.includes(x)&&x!==i.by)
    const participants=unique([i.by,i.owner,...i.assignees,...i.reviewers,...i.cc])
    if(i.access==='people') i.allow=unique([...participants,...i.allow])
    check(!i.exclude.some(k=>participants.includes(k)),'作成者や担当者・確認者・CCは閲覧対象から外せません。')
    if(i.access==='group')check(i.groups.length>0,'公開する部署を選んでください。')
    checkPeople(db,i.allow)
    checkAccess(db,i,participants)
    if(i.consult)checkAccess(db,i,[i.consult.to])
    if(task(i)){
      const changed=old&&(i.mode!==old.mode||i.lead!==old.lead||i.assignees.slice().sort().join()!==old.assignees.slice().sort().join())
      const submitted=old?.parts.some(w=>w.sub)
      if(submitted){
        check(!changed&&i.required===old.required&&i.parentMode===old.parentMode,'提出後は担当者・提出方法・完了条件を変更できません。')
        check(i.reviewers.slice().sort().join()===old.reviewers.slice().sort().join(),'提出後の確認者は変更できません。')
      }
      if(!old||changed){
        const part=(key,people)=>({key,people,state:'idle',assigned:now,due:i.due,reviewers:[],sub:''})
        i.parts=i.mode==='each'?i.assignees.map(uid=>part(uid,[uid])):[part('team',i.mode==='lead'?[i.lead]:i.assignees)]
      }else{
        for(const w of i.parts){
          if(w.state!=='fix'&&w.due!==i.due){w.due=i.due;w.assigned=now}
          if(w.state==='review'&&i.reviewDue!==old.reviewDue&&i.reviewDue){w.reviewDue=i.reviewDue;w.reviewSet=now}
          if(w.state==='review')checkAccess(db,i,w.reviewers)
        }
      }
    }
    return i
  }
  function autoComplete(db,p){
    return !!(isAuto(db,p)&&liveChildren(db,p).every(x=>status(db,x)==='done'))
  }
  function recalc(db,i){
    const p=i.kind==='sub'?get(db,i.parent):i.kind==='task'?i:null
    if(p)p.autoDone=autoComplete(db,p)
  }
  function deputyFor(db,i,w,uid,now){
    if(w.state!=='review'||w.reviewers.includes(uid)||blocked(db,i)||!canRead(db,i,user(db,uid)))return ''
    const sub=i.timeline.find(e=>e.id===w.sub)
    if(!sub||sub.by===uid)return ''
    return w.reviewers.find(id=>{
      const u=user(db,id),d=u?.deputy
      return d?.to===uid&&d.start<=now&&now<d.end&&canRead(db,i,u)
    })||''
  }
  function transferMode(db,i,actor,from,to){
    if(!task(i)||!canEdit(db,i,actor)||!user(db,to)?.active||from===to||!user(db,from)||
       ancestors(db,i).some(p=>p.flag==='cancel')||i.flag==='cancel'||i.parts.every(w=>w.state==='done'))return ''
    const all=[i.owner,...i.assignees,...i.reviewers,...i.parts.filter(w=>w.state==='review').flatMap(w=>w.reviewers)]
    if(!all.includes(from))return ''
    if(i.assignees.includes(from)&&i.assignees.includes(to))return ''
    if(i.mode==='each'&&i.parts.some(w=>w.key===from&&w.state==='done'))return ''
    if(i.parts.some(w=>w.state==='review'&&w.reviewers.includes(from)&&i.timeline.find(e=>e.id===w.sub)?.by===to))return ''
    if(canRead(db,i,user(db,to)))return 'visible'
    return i.access==='people'&&!i.exclude.includes(to)&&(!i.parent||canRead(db,get(db,i.parent),user(db,to)))?'grant':''
  }
  function handover(db,actor,a,now){
    const from=clean(a.from),to=clean(a.to)
    const requested=Array.isArray(a.rows)?a.rows:[]
    check(requested.length&&unique(requested.map(r=>r?.id)).length===requested.length,'対象の業務を選択してください。')
    const rows=requested.map(r=>{
      const x=get(db,r.id)
      const mode=x&&transferMode(db,x,actor,from,to)
      check(mode&&x.version===r.version&&mode===r.mode,'対象業務または閲覧範囲に変更があります。選び直してください。')
      check(mode!=='grant'||a.grant===true,'引き継ぎ先への閲覧許可を確認してください。')
      return {x,mode}
    })
    const swap=ids=>unique(ids.map(v=>v===from?to:v))
    for(const {x,mode} of rows){
      if(mode==='grant')x.allow=unique([...x.allow,to])
      if(x.owner===from)x.owner=to
      if(x.lead===from)x.lead=to
      x.assignees=swap(x.assignees)
      x.reviewers=swap(x.reviewers)
      x.cc=x.cc.filter(v=>v!==to)
      if(x.consult?.to===from)x.consult.to=to
      for(const w of x.parts){
        if(w.state==='done')continue
        if(w.key===from)w.key=to
        w.people=swap(w.people)
        if(w.state==='review')w.reviewers=swap(w.reviewers)
      }
      const e=event(x,actor,'handover',{mentions:[to],text:user(db,from).name+' さんから '+user(db,to).name+' さんに引き継ぎました。'+(mode==='grant'?'引き継ぎ先に閲覧を許可しました。':'')},now)
      notify(db,x,e,[from,to],'担当の引き継ぎがありました','request')
    }
    return {count:rows.length}
  }
  function advance(ts,freq,n){
    if(!ts)return 0
    if(freq!=='monthly')return ts+n*day*(freq==='weekly'?7:1)
    const d=new Date(ts+9*hour),date=d.getUTCDate()
    d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n)
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()
    d.setUTCDate(Math.min(date,last))
    return d.getTime()-9*hour
  }
  function newRule(freq,until,now){
    check(['daily','weekly','monthly'].includes(freq),'繰り返しの種類を確認してください。')
    const next=advance(now,freq,1)
    check(!until||until>=next,'終了日は次回の作成日以降にしてください。')
    return {freq,anchor:now,next,n:1,until,paused:false,error:''}
  }
  function dueSeries(db,i,now){
    return i.repeat&&!i.repeat.paused&&i.repeat.next<=now&&!blocked(db,i)&&i.kind==='task'
  }
  function needsTick(db,now=Date.now()){return db.items.some(i=>dueSeries(db,i,now))}
  function generateDue(db,now=Date.now()){
    let count=0
    for(const x of db.items.slice()){
      while(count<32&&dueSeries(db,x,now)){
        const r=x.repeat,at=r.next,owner=user(db,x.by)
        if(r.until&&at>r.until){r.paused=true;r.error='期間終了';break}
        try{
          check(canRead(db,x,owner),'作成者が利用できません。')
          const shift=t=>t?advance(t,r.freq,r.n):0
          const due=shift(x.due)
          // Preserve a lead time on short months even when two different dates clamp to month-end.
          const effectiveDue=due<at?at+Math.max(x.due-r.anchor,0):due
          const req={...x,op:'create',id:'',repeatFreq:'',repeatUntil:0,start:shift(x.start),due:effectiveDue,
            reviewDue:x.reviewDue?Math.max(shift(x.reviewDue),effectiveDue):0}
          const fresh=parseItem(db,owner,req,null,at)
          const e=event(fresh,owner,'created',{text:fresh.body,notes:fresh.notes,mentions:fresh.assignees,cc:fresh.cc,due:fresh.due},at)
          db.items.push(fresh)
          notify(db,fresh,e,[...fresh.assignees,fresh.owner],'繰り返しの業務依頼が届きました','request')
          notify(db,fresh,e,fresh.cc,'CCで共有されました','cc')
          count++;r.n++;r.next=advance(r.anchor,r.freq,r.n)
          if(r.until&&r.next>r.until){r.paused=true;r.error='期間終了'}
        }catch{
          r.paused=true;r.error='担当者・公開範囲・期限を確認してください'
        }
      }
    }
    return count
  }

  function apply(db,uid,a,files=[],now=Date.now()){
    const actor=user(db,uid)
    check(actor?.active,'ログインし直してください。')
    const text=clean(a.text),notes=clean(a.notes)
    if(['consult','resolve','react','catGear'].includes(a.op)){
      const handle=typeof socialApply==='function'?socialApply:require('./social.js').socialApply
      return handle(db,actor,a,now,{event,notify,canRead,canEdit,user,get,task,check,clean,unique,blocked,status,progress})
    }
    if(a.op==='handover')return handover(db,actor,a,now)
    if(a.op==='delegate'){
      if(!a.to){actor.deputy=null;return {}}
      const to=clean(a.to),start=timeValue(a.start),end=timeValue(a.end)
      check(to!==uid&&user(db,to)?.active,'有効な代理者を選んでください。')
      check(start&&start<end&&end>now,'代理期間の開始と終了を確認してください。')
      actor.deputy={to,start,end}
      return {}
    }
    if(a.op==='cat'){
      actor.cat=choice(a.mode,['walk','sit','off'],'walk')
      return {}
    }
    if(a.op==='read'){
      const seen=snapshot(db,uid,now).notifications.filter(n=>a.all||n.id===a.id)
      actor.read=unique([...actor.read,...seen.map(n=>n.id)])
      return {}
    }
    const original=get(db,a.id)
    if(a.op==='create'||a.op==='edit'){
      const old=a.op==='edit'?original:null
      if(a.op==='edit'){
        check(canEdit(db,old,actor),'編集できません。')
        check(a.version===old.version,'更新がありました。画面を開き直してください。')
      }
      const item=parseItem(db,actor,a,old,now)
      if(old){
        db.items[db.items.indexOf(old)]=item
        for(const desc of db.items.filter(i=>!i.deleted&&ancestors(db,i).includes(item))){
          checkAccess(db,desc,[desc.by,desc.owner,...desc.reviewers,...desc.assignees,...desc.cc,...(desc.consult?[desc.consult.to]:[]),...desc.parts.flatMap(p=>p.state==='review'?p.reviewers:[])])
        }
      }else db.items.push(item)
      const details=[]
      if(old){
        if(old.title!==item.title)details.push('件名を変更')
        if(old.due!==item.due)details.push('期限を変更　'+(old.due?jst(old.due).replace('T',' '):'なし')+' → '+(item.due?jst(item.due).replace('T',' '):'なし'))
        if(old.assignees.join()!==item.assignees.join())details.push('担当者を変更')
        if(old.reviewDue!==item.reviewDue)details.push('確認期限を変更')
        if((old.estimate||0)!==(item.estimate||0))details.push('想定工数を変更')
        if(old.repeat?.freq!==item.repeat?.freq||old.repeat?.until!==item.repeat?.until)details.push('繰り返しを変更')
        if(old.notes!==item.notes)details.push('共有備考を変更')
      }
      const e=event(item,actor,old?'edit':'created',{files,text:old?details.join(' ／ ')||'内容を更新しました。':item.body,notes:item.notes,mentions:item.assignees,cc:item.cc,due:item.due},now)
      notify(db,item,e,[...item.assignees,item.owner],old?'業務が更新されました':task(item)?'新しい業務依頼です':kindNames[item.kind]+'に追加されました','request')
      if(!old)notify(db,item,e,item.cc,'CCで共有されました','cc')
      recalc(db,item)
      return {id:item.id}
    }
    const i=original
    if(a.op==='restore'){
      check(canEdit(db,i,actor,true)&&i.deleted,'復元できません。')
      if(i.parent)check(!blocked(db,get(db,i.parent)),'先に親の項目を復元してください。')
      delete i.deleted
      event(i,actor,'restore',{text:'ゴミ箱から復元しました。'},now)
      recalc(db,i)
      return {id:i.id}
    }
    check(canRead(db,i,actor),'対象を表示できません。')
    if(a.op==='pin'){
      check(task(i),'業務を選択してください。')
      actor.templates=unique([...(actor.templates||[]).filter(k=>k!==i.id),a.active?i.id:''])
      return {id:i.id}
    }
    if(a.op==='series'){
      check(i.repeat&&canEdit(db,i,actor)&&i.version===a.version,'繰り返し設定を更新できません。画面を更新してください。')
      if(a.action==='stop')i.repeat=null
      else if(a.action==='pause')i.repeat.paused=true
      else{
        check(a.action==='resume'&&actor.id===i.by,'再開できるのは作成者です。')
        const r=i.repeat
        while(r.next<=now){r.n++;r.next=advance(r.anchor,r.freq,r.n)}
        check(!r.until||r.next<=r.until,'繰り返しの終了日を延ばしてください。')
        r.paused=false;r.error=''
      }
      event(i,actor,'series',{text:({stop:'繰り返しを解除しました。',pause:'繰り返しを一時停止しました。',resume:'次回分から再開します。'})[a.action]},now)
      return {id:i.id}
    }
    if(a.op==='seen'){
      actor.seen[i.id]=Math.max(actor.seen[i.id]||0,Math.min(a.until||now,now))
      actor.read=unique([...actor.read,...snapshot(db,uid,now).notifications.filter(n=>n.item===i.id&&n.at<=actor.seen[i.id]).map(n=>n.id)])
      return {id:i.id}
    }
    if(a.op==='delete'){
      check(canEdit(db,i,actor),'削除権限がありません。')
      i.deleted=now
      recalc(db,i)
      return {}
    }
    if(['hold','resume','cancel'].includes(a.op)){
      check(canEdit(db,i,actor)&&status(db,i)!=='done','状態を変更できません。')
      check(a.op==='resume'?!!i.flag:!i.flag,'すでに状態が変わっています。')
      i.flag=a.op==='resume'?'':a.op
      event(i,actor,a.op,{text},now)
      recalc(db,i)
      return {id:i.id}
    }
    const mentions=unique(a.mentions)
    const cc=unique(a.cc).filter(k=>!mentions.includes(k)&&k!==uid)
    checkAccess(db,i,[...mentions,...cc])
    if(a.op==='comment'||a.op==='report'){
      check(text||files.length,'本文を入力するか、ファイルを添付してください。')
      const e=event(i,actor,a.op,{text,notes,files,mentions,cc,subject:clean(a.subject)},now)
      notify(db,i,e,mentions,a.op==='comment'?'コメントでメンションされました':'進捗報告が届きました','mention')
      notify(db,i,e,cc,'進捗報告が共有されました','cc')
      return {id:i.id}
    }
    check(task(i)&&!blocked(db,i)&&!i.autoDone,'現在、この操作はできません。')
    if(a.op==='start'){
      const w=pickPart(i,uid)
      check(w&&w.state==='idle','着手できる業務ではありません。')
      w.state='active'
      event(i,actor,'start',{text:'作業に着手しました。'},now)
    }else if(a.op==='submit'){
      const w=pickPart(i,uid)
      check(ready(db,i),liveChildren(db,i).some(c=>canRead(db,c,actor))?'子業務をすべて完了してから提出してください。':'現在、この操作はできません。')
      check(w,'提出できる担当者ではないか、提出済みです。')
      check(!i.required||text||files.length,'成果物の本文または添付資料が必要です。')
      check(mentions.length,'確認者を指定してください。')
      const due=timeValue(a.due)
      check(due,'確認期限を設定してください。')
      const type=w.sub?'resubmit':i.required?'submit':'complete'
      const e=event(i,actor,type,{files,text,notes,mentions,cc,due,part:w.key,subject:clean(a.subject)},now)
      Object.assign(w,{state:'review',sub:e.id,reviewers:mentions,reviewDue:due,reviewSet:now})
      notify(db,i,e,mentions,type==='resubmit'?'再提出されました':'確認の依頼が届きました','review')
      if(type!=='resubmit')notify(db,i,e,cc,'提出内容が共有されました','cc')
    }else if(a.op==='approve'||a.op==='return'){
      const w=i.parts.find(w=>w.sub&&w.sub===a.ref&&w.state==='review')
      check(w,'この提出はすでに処理されました。最新の状態をご確認ください。')
      const proxy=deputyFor(db,i,w,uid,now)
      check(w.reviewers.includes(uid)||proxy,'指定確認者だけが判断できます。')
      const back=a.op==='return',due=back?timeValue(a.due):0
      if(back)check(text&&due,'修正理由と再提出期限を入力してください。')
      const sub=i.timeline.find(e=>e.id===w.sub)
      const e=event(i,actor,a.op,{text,files,notes:proxy?user(db,proxy).name+' さんの代理で'+(back?'差し戻し':'承認')+(notes?'　'+notes:''):notes,deputyFor:proxy,due,ref:w.sub,part:w.key},now)
      w.state=back?'fix':'done'
      if(back){w.due=due;w.assigned=now}
      notify(db,i,e,[sub.by],back?'差し戻しがあります':'提出が承認されました',back?'fix':'done')
      if(proxy)notify(db,i,e,[proxy],back?'代理者が差し戻しました':'代理者が承認しました','info')
      if(status(db,i)==='done')i.consult=null
      recalc(db,i)
    }else throw new Error('操作を確認してください。')
    return {id:i.id}
  }
  return {init,member,id,day,hour,jst,clock,clean,check,unique,user,get,task,kids,ancestors,canRead,canEdit,status,blocked,isAuto,ready,units,progress,nextDeadline,pickPart,reviews,labels,events,kindNames,apply,snapshot,schedule,advance,needsTick,generateDue,transferMode}
})()
if(typeof module!=='undefined'&&module.exports)module.exports=Core
