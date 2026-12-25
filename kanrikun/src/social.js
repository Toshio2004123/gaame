// Shared rules for consultations, timeline acknowledgments and personal cat options.
// Only explicit requests appear in the timeline. Reactions never advance approval state.
const socialGear={auto:0,none:0,ball:1,flower:3,crown:5}
const socialReactions={seen:'確認済み',thanks:'ありがとう'}
function socialSchedule(item,uid,now){
  const c=item.consult
  if(!c?.due||c.to!==uid)return []
  const entries=[],title=c.kind==='decision'?'判断':'相談への回答'
  const push=(at,kind,message)=>entries.push({id:`consult-${c.ref}-${at}-${kind}`,uid,item:item.id,at,kind,message,ref:c.ref})
  for(const [hours,label] of [[72,'3日'],[24,'1日'],[6,'6時間']]){
    const at=c.due-hours*3600000
    if(at>=c.at&&at<=now)push(at,'reminder',`${title}の期限まであと${label}です`)
  }
  // 09:00 JST. Stop reminders as soon as this exact request is resolved.
  const dayStart=Math.floor(now/86400000)*86400000
  if(dayStart>c.due)push(dayStart,'overdue',`${title}の期限を過ぎています`)
  return entries
}
function socialApply(db,actor,a,now,rules){
  const {event,notify,canRead,canEdit,user,get,task,check,clean,unique,blocked,status,progress}=rules
  check(actor?.active,'ログインし直してください。')
  const uid=actor.id
  if(a.op==='catGear'){
    check(typeof a.gear==='string'&&Object.hasOwn(socialGear,a.gear),'小物を選択してください。')
    if(socialGear[a.gear]){
      const items=db.items.filter(i=>canRead(db,i,actor))
      const done=progress({items,users:db.users},items,uid).done
      check(done>=socialGear[a.gear],'この小物を使うには、もう少し業務の完了が必要です。')
    }
    actor.catGear=a.gear
    return {}
  }
  const i=get(db,a.id)
  check(i&&canRead(db,i,actor)&&task(i),'対象を表示できません。')
  if(a.op==='react'){
    const e=i.timeline.find(ev=>ev.id===a.ref)
    check(e&&typeof a.kind==='string'&&Object.hasOwn(socialReactions,a.kind),'リアクションの対象を確認してください。')
    check(typeof a.active==='boolean','リアクションの状態を選択してください。')
    const ids=new Set(e.reactions?.[a.kind]||[])
    if(a.active===ids.has(uid))return {id:i.id}
    if(a.active)ids.add(uid)
    else ids.delete(uid)
    e.reactions??={}
    if(ids.size)e.reactions[a.kind]=[...ids]
    else delete e.reactions[a.kind]
    if(!Object.keys(e.reactions).length)delete e.reactions
    return {id:i.id}
  }
  if(a.op==='consult'){
    check(!i.consult,'すでに相談中です。解決後に新しい相談を作成できます。')
    // A private child cannot affect the parent's state in the requester's view.
    const children={items:db.items.filter(x=>x.parent===i.id&&canRead(db,x,actor))}
    check(!blocked(db,i)&&status(children,{...i,autoDone:false})!=='done','現在、この業務では相談を作成できません。')
    const kind=a.kind||'consult',reason=clean(a.reason),to=clean(a.to),due=a.due??0
    check(['consult','decision'].includes(kind)&&reason,'相談の種類と内容を確認してください。')
    check(to&&to!==uid&&canRead(db,i,user(db,to)),'この業務を閲覧できるほかのメンバーを選択してください。')
    check(Number.isSafeInteger(due)&&(due===0||due>now&&due<253402300800000),'回答期限は現在より後の日時を指定してください。')
    const e=event(i,actor,'consult',{text:reason,mentions:[to],due,kind},now)
    i.consult={kind,reason,to,due,by:uid,at:now,ref:e.id}
    notify(db,i,e,[to],kind==='decision'?'判断を求められています':'業務の相談が届きました','consult')
  }else if(a.op==='resolve'){
    const c=i.consult
    check(c&&c.ref===a.ref,'相談が解決済みか更新されています。最新の内容をご確認ください。')
    check([c.by,c.to].includes(uid)||canEdit(db,i,actor),'相談者・回答者・業務の編集者が解決できます。')
    const text=clean(a.text)
    check(text,'回答や解決内容を入力してください。')
    const mentions=unique([c.by,c.to]).filter(id=>id!==uid&&canRead(db,i,user(db,id)))
    const e=event(i,actor,'resolve',{text,mentions,kind:c.kind,ref:c.ref},now)
    i.consult=null
    notify(db,i,e,mentions,c.kind==='decision'?'判断結果が記録されました':'相談が解決しました','resolve')
  }else check(false,'この操作は利用できません。')
  return {id:i.id}
}
if(typeof module!=='undefined'&&module.exports)module.exports={socialApply,socialSchedule,socialGear,socialReactions}
