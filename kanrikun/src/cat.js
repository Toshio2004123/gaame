// Original vector artwork. Each group has its own joint in local coordinates.
const companions=[
  {id:'mugi',name:'むぎ',coat:'茶トラ',color:'honey',eyes:'olive',x:66,y:77,tilt:-6,s:1,voice:'ごろごろ…'},
  {id:'hachi',name:'ハチ',coat:'ハチワレ',color:'slate',eyes:'jade',x:180,y:69,tilt:1,s:1.09,voice:'にゃーん！'},
  {id:'mike',name:'みけ',coat:'三毛',color:'cream',eyes:'amber',x:293,y:87,tilt:7,s:.97,voice:'すりすり…'}
]
// Use only the current user's filtered view, including per-person approval on group work.
const kitPrizes=[
  ['ball','むぎの毛糸玉','前足でころころ'],
  ['flower','みけの花飾り','首をかしげてにっこり'],
  ['crown','ハチの王冠','おじぎでごあいさつ']
]
function catGrowth(){
  if(typeof db==='undefined'||!db?.me)return {done:0,choice:'none',toys:''}
  const done=Core.progress(db,db.items,db.me).done
  const choice=Object.hasOwn(socialGear,db.catGear)&&done>=socialGear[db.catGear]?db.catGear:'auto'
  const toys=kitPrizes.filter(([id])=>socialGear[id]<=done&&(choice==='auto'||choice===id)).map(([id])=>id).join(' ')
  return {done,choice,toys}
}
function growthSettings(){
  const {done,choice}=catGrowth()
  const next=kitPrizes.find(([id])=>done<socialGear[id])
  const choiceAttrs=id=>`aria-pressed="${choice===id}"`
  return `<section class="kit-growth">
    <div class="split"><h3>${I('paw',17)}猫の育成</h3><span>担当業務の完了　${done}件</span></div>
    <progress max="${socialGear.crown}" value="${Math.min(done,socialGear.crown)}" aria-label="猫の育成"></progress>
    <p class="hint">${next?`あと${socialGear[next[0]]-done}件で「${next[1]}」が使えます。`:'3匹の小物がすべて使えます。'}</p>
    <div class="kit-unlocks">${kitPrizes.map(([id,title,move])=>{
      const required=socialGear[id],locked=done<required
      return `<button type="button" class="kit-prize" data-act="social-gear" data-id="${id}" ${choiceAttrs(id)} ${locked?'disabled':''}>
        ${I(locked?'lock':choice===id?'check':'paw',15)}<b>${title}</b><small>${move}</small><span>${locked?required+'件で開放':choice===id?'選択中':'選択する'}</span>
      </button>`
    }).join('')}</div>
    <div class="kit-modes">${btn('使える小物をすべて表示','social-gear','','compact','auto',choiceAttrs('auto'))}${btn('小物なし','social-gear','','compact','none',choiceAttrs('none'))}</div>
    <p class="hint">閲覧できる自分の担当業務だけで集計します。新しい仕草は「おさんぽ」で見られます。</p>
  </section>`
}
let litterSerial=0
function tabby(){
  // The settings preview and the sidebar can be mounted at the same time.
  const key='litter-'+(++litterSerial)+'-'
  const ink='#392f38',plum='#6a4343',milk='#fff6e5',white='#fffefa'
  const gradients={
    cream:['#fffffb','#fff5e3','#ebcdb6'],honey:['#ffe0a2','#ffb560','#df6a32'],
    slate:['#66718b','#404c64','#252d43'],peach:['#ffb9a5','#fd8b80','#d66b71'],
    olive:['#3b4234','#9eae4c','#ffdc71'],jade:['#295269','#62cfbe','#c2f3c3'],
    amber:['#653728','#ed9436','#ffdd76'],mint:['#c1ffdd','#5ad5b8','#0ba78d'],
    brass:['#fff3b1','#ffc34a','#e27b29'],rose:['#fab19a','#f57976','#e45165']
  }
  const paint=id=>`url(#${key+id})`
  const defs=Object.entries(gradients).map(([id,c])=>`<linearGradient id="${key+id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c[0]}"/><stop offset=".56" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>`).join('')
  const path=(d,fill,stroke='none',w=0)=>`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`
  const line=(d,c,w)=>path(d,'none',c,w)
  const oval=(x,y,rx,ry,f)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}"/>`
  const mirror=(s,art)=>`<g transform="scale(${s} 1)">${art}</g>`
  const sparkle=(x,y,r)=>`<g transform="translate(${x} ${y}) scale(${r})" class="kit-star">${path('M0 -10Q1 -1 8 0Q1 1 0 10Q-1 1 -8 0Q-1 -1 0 -10','#ffe195')}</g>`
  const yarn=`<g opacity="0" class="kit-yarn" transform="translate(39 -6)">
    ${line('M-1 10Q11 18 20 10Q25 4 30 8','#f7aea5',2.8)}
    <g class="kit-roll">
      ${oval(0,0,14.2,14.2,ink)}${oval(0,0,12.4,12.4,paint('rose'))}
      ${line('M-11 -5Q0 -2 5 10M-10 1Q-2 4 0 11M-7 -9Q6 -5 9 6M-3 -7Q2 -11 8 -8M2 -4Q7 -6 11 -3','#ffdcbd',1.8)}
    </g>
  </g>`
  const bloom=`<g opacity="0" class="kit-flower" transform="translate(31 -28)">
    <g class="kit-petals">
      ${path('M-1 2Q-1 13 15 12Q13 -1 0 -1',paint('mint'),ink,1.6)}
      ${[0,72,144,216,288].map(r=>`<g transform="rotate(${r})">${path('M-2 2Q-14 -11 0 -14Q14 -11 2 2',paint('rose'),ink,1.5)}</g>`).join('')}
      ${oval(0,0,6,6,ink)}${oval(0,0,4.5,4.5,paint('brass'))}${oval(-1,-1,1.5,1.5,white)}
    </g>
  </g>`
  const crown=`<g opacity="0" class="kit-crown" transform="translate(0 -32)">
    ${path('M-14 0L-18 -17L-7 -10L0 -20L7 -10L18 -17L14 0Z',paint('brass'),ink,2.3)}
    ${line('M-12 -3H12',milk,1.5)}
    ${path('M0 -14L4 -9L0 -5L-4 -9Z',paint('rose'),plum,1.2)}
    ${[-18,0,18].map(x=>oval(x,x?-17:-20,2.25,2.25,'#fff0aa')).join('')}
  </g>`
  const ear=(s,fur)=>mirror(s,`<g class="kit-ear">
    ${path('M-43 -9C-45 -22 -46 -47 -41 -51C-37 -54 -19 -43 -13 -34L-22 -21Z',paint(fur),ink,2.5)}
    ${path('M-39 -18Q-42 -38 -39 -45Q-32 -43 -21 -31Z',paint('peach'))}
    ${line('M-42 -33Q-43 -47 -40 -48Q-37 -49 -32 -45',milk,1.9)}
    ${path('M-39 -17L-39 -32L-35 -27L-35 -33L-29 -24Z',milk)}
  </g>`)
  function eye(x,iris,dark,side){
    const size=iris==='jade'?10:9.5
    return `<g transform="translate(${x} 1)">
      ${line('M-5 -14Q0 -17 4 -15',dark?'#f9edda':'#ab6137',2.5)}
      <g class="kit-blink">
        ${oval(0,0,size+1,11.7,ink)}
        ${oval(0,.5,size-1,9.9,paint(iris))}
        <g class="kit-gaze">
          ${oval(-.6,-1.6,6.7,8.3,'#211d2a')}
          ${oval(-3.6,-5,3.35,3.35,white)}
          ${oval(3.6,1.4,1.65,1.65,white)}
        </g>
        ${line('M-3 8Q0 9 3 8','#fffee6',1.2)}
      </g>
      <g opacity="0" class="kit-happy">${line('M-8 4Q0 -7 8 4',dark?white:ink,3.4)}</g>
      <g opacity="0" class="kit-closed">${line('M-8 1Q0 8 8 1',dark?white:ink,3.2)}</g>
      ${mirror(side,`${oval(10,14,7.6,3.5,'#f79988')}${line('M7 15L9 12M12 15L14 12','#ffdfca',1.25)}`)}
    </g>`
  }
  const head='M-45 -5C-43 -26 -26 -38 -7 -38L-11 -43Q-3 -42 2 -38L2 -43L11 -38C32 -36 43 -23 45 -6L49 -8L47 0L51 -1Q48 7 44 10L48 10Q39 31 2 32Q-35 33 -47 11L-42 11L-50 2L-46 2L-50 -6Z'
  function face({id,eyes,color,tilt}){
    const tab=id==='mugi',bib=id==='hachi',tri=id==='mike'
    const patches=tab?`
        ${path('M-18 -37Q-17 -22 -11 -23Q-8 -25 -11 -39M-5 -39Q-5 -18 0 -19Q4 -19 6 -40M12 -38Q9 -25 13 -24Q19 -23 20 -36','#c46331')}
        ${[-1,1].map(s=>mirror(s,path('M-46 -12Q-25 -9 -41 -5L-47 -4M-49 2Q-26 1 -41 7L-49 8','#c46331'))).join('')}
        ${path('M-37 20Q-21 24 -13 15Q-5 7 0 7Q6 7 13 15Q22 24 39 19Q27 36 0 36Q-26 35 -37 20',paint('cream'))}`:bib?`
        ${path('M-46 11Q-21 23 -10 5C-6 -2 -5 -19 1 -23C6 -18 6 -3 11 4Q23 22 47 9L46 33L-44 35Z',paint('cream'))}
        ${path('M-34 -26Q-21 -36 -10 -33L-17 -28L-14 -30Q-28 -30 -34 -22Z','#808da3')}`:`
        ${path('M-51 7L-49 -45L-2 -44Q1 -30 -6 -20Q-14 -13 -29 -12Q-32 5 -51 7',paint('honey'))}
        ${path('M9 -42Q3 -30 14 -20Q23 -13 34 -13Q37 -1 53 -2L51 -41Z',paint('slate'))}
        ${path('M28 19Q37 13 47 16L44 23L30 28Z','#ec9453')}`
    return `<g transform="rotate(${tilt})"><g class="kit-head">
      ${ear(1,tri?'honey':color)}${ear(-1,tri?'slate':color)}
      <g clip-path="${paint('clip')}">
        ${path(head,paint(color))}${patches}
        ${line('M-42 -17Q-29 -37 -10 -36M13 -36Q31 -34 39 -22',bib?'#9caabd':'#fff7d8',2.1)}
        ${line('M-45 14Q-30 35 3 33Q31 33 45 13','#dca582',6)}
      </g>
      ${line('M-44 -12Q-42 -26 -25 -34M-25 -34Q-19 -37 -7 -38L-11 -43Q-3 -42 2 -38L2 -43L11 -38Q20 -37 26 -34M26 -34Q41 -25 44 -12',ink,2.2)}
      ${line('M-44 -12L-45 -5L-50 -6L-46 2L-50 2L-42 11L-47 11Q-35 33 2 32Q39 31 48 10L44 10Q48 7 51 -1L47 0L49 -8L45 -6L44 -12',ink,2.5)}
      ${eye(-20,eyes,bib,-1)}${eye(20,eyes,bib,1)}
      ${oval(-5,14,7,5,milk)}${oval(5,14,7,5,milk)}
      ${path('M-4 9Q0 7.5 4 9Q4 12 0 13Q-4 12 -4 9',paint('rose'),plum,1.5)}
      ${tab?path('M-6 16Q-1 29 6 16L0 14Z',paint('rose'),plum,1.5):''}
      ${line('M0 12V14Q-3.6 19 -8 15M0 14Q4 19 8 15',plum,2.15)}
      ${[-1,1].map(s=>mirror(s,line('M-36 11L-50 8M-35 16L-49 20',bib?'#fff1cf':'#ae7358',1.8))).join('')}
      ${bib?crown:tri?bloom:''}
    </g></g>`
  }
  function lower({id,color}){
    const tux=id==='hachi',patch=id==='mike'
    const paw=`${path('M-12 -3C-12 -13 10 -14 12 -3Q14 5 1 5Q-12 5 -12 -3Z',paint('cream'),ink,2.3)}
      ${line('M-5 3L-4 -1M2 4L3 0','#b08978',1.6)}`
    const tailPath=patch?'M30 -8Q57 -11 52 -31Q50 -39 44 -36':tux?'M26 -9C54 -3 56 -25 45 -31':'M-25 -11Q-56 0 -51 -28Q-49 -36 -43 -34'
    const swing=patch||tux?1:-1
    const wand=`<g class="kit-tail" style="transform-origin:${swing*27}px -9px">
       ${line(tailPath,ink,19)}${line(tailPath,paint(patch?'honey':color),14)}
       ${tux?line('M49 -25L45 -31',milk,14):patch?line('M52 -31Q50 -39 44 -36',paint('slate'),14):
       line('M-36 -5L-35 -14M-49 -11L-42 -17','#bb612c',4)+line('M-51 -28Q-49 -36 -43 -34',milk,14)}
    </g>`
    const body=patch?'M-39 -10Q-43 -39 -12 -38L16 -37Q41 -36 41 -11Q41 4 0 3Q-39 4 -39 -10Z':'M-37 -9Q-39 -17 -29 -27Q-31 -39 -19 -50H18Q30 -40 30 -26Q40 -17 37 -8Q37 3 0 2Q-38 4 -37 -9Z'
    return `${wand}<g class="kit-body">
      ${path(body,paint(color),ink,2.7)}
      ${patch?path('M-38 -16Q-23 -30 -18 -12Q-25 -7 -34 -5Z',paint('slate'))+path('M23 -22Q40 -22 39 -10L34 -5Q21 -4 23 -22',paint('honey')):path('M-18 -8Q-19 -23 -12 -38H14Q23 -13 16 -5Q6 1 -18 -8',paint('cream'))}
      ${!patch&&!tux?line('M24 -27L29 -28M26 -23L32 -22','#be6034',3.3):''}
      ${tux?`<g class="kit-bow" transform="translate(0 -29)">
          ${[-1,1].map(s=>mirror(s,path('M0 0Q21 -16 19 -5L18 4Q17 12 0 0Z',paint('mint'),ink,2))).join('')}
          ${oval(0,1,6.4,6.6,ink)}${oval(0,1,5,5,paint('brass'))}${oval(-1,-1,1.7,1.7,white)}
      </g>`:''}
    </g>${[-1,1].map(s=>`<g transform="translate(${s*(patch?19:14)} 0)"><g class="kit-foot ${s===1?'kit-right':'kit-left'}">${paw}</g></g>`).join('')}`
  }
  function cat(c){
    const lift=c.y-138
    return `<g transform="translate(${c.x} 138)" data-cat="${c.id}">
      ${oval(0,1,51,6,'#092a35')}
      <g class="kit-step"><g class="kit-hop">${lower(c)}
        <g transform="translate(0 ${lift}) scale(${c.s})">${face(c)}</g>
      </g></g>
      ${c.id==='mugi'?yarn:''}
      <g transform="translate(0 ${lift-45})">
        <g class="kit-heart" opacity="0">${path('M0 5C-17 -6 -6 -15 0 -9C7 -15 17 -6 0 5',paint('rose'),milk,1.5)}</g>
        <g class="kit-zz" opacity="0">${line('M-6 1H0L-6 7H0M4 -11H13L4 -2H13','#a9e7d8',2.8)}</g>
      </g>
    </g>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="pet-art" data-toys="${catGrowth().toys}" aria-hidden="true" focusable="false" viewBox="0 0 360 156" stroke-linecap="round" stroke-linejoin="round">
      <defs>${defs}<clipPath id="${key}clip"><path d="${head}"/></clipPath></defs>
      ${line('M16 144H344','#578188',2)}
      ${sparkle(119,21,.81)}${sparkle(249,32,.93)}${sparkle(12,48,.63)}${sparkle(345,35,.47)}
      ${oval(99,14,2.5,2.5,'#97dcc8')}${oval(264,18,3,3,'#97dcc8')}
      ${companions.map(cat).join('')}
    </svg>`
}
function petPanel(){
  return `<div id="companion">
    <div id="pet">
      <span class="pet-label" id="pet-label">おつかれさまです</span>
      <div class="kit-scene">${tabby()}<div class="kit-targets">
        ${companions.map(c=>`<button type="button" class="plain" data-act="pet" data-id="${c.id}" aria-label="${c.coat}の${c.name}をなでる" title="${c.name}をなでる"></button>`).join('')}
      </div></div>
    </div>
    <div class="pet-prefs split"><button type="button" class="plain" data-act="settings" title="動きの設定">${symbol('settings',16)}Mods</button>
    <button type="button" id="cat-switch" class="plain" role="switch" data-act="cat" aria-checked="true">猫の表示<i></i></button></div>
  </div>`
}
// One clock drives three independent state machines. Repaints preserve each
// kitten's action, turn in its routine, and scheduled wake-up time.
const petState={mode:'',timer:0,node:null,kittens:[],toys:''}
const kitReduce=typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)')
const kitRoutines={
  mugi:{start:1300,rest:2900,toy:'ball',moves:['walking','playing','stretching','watching','playing','asleep']},
  hachi:{start:3700,rest:4400,toy:'crown',moves:['watching','stretching','playing','asleep','walking']},
  mike:{start:5600,rest:5100,toy:'flower',moves:['asleep','playing','walking','watching','stretching']}
}
const kitTiming={walking:6400,stretching:4050,watching:3200,playing:4100,asleep:10200}
const kitRandom=max=>Math.floor(Math.random()*max)
function kitAction(k,action,now,duration){
  k.action=action
  k.started=now
  k.next=now+duration
  k.element?.setAttribute('data-motion',action)
}
function syncCat(mode){
  const pet=$('pet')
  if(!pet)return
  const on=mode!=='off',now=Date.now()
  $('cat-switch').setAttribute('aria-checked',String(on))
  const toys=on?catGrowth().toys:''
  if(toys!==petState.toys||petState.node!==pet){
    pet.querySelector?.('.pet-art')?.setAttribute('data-toys',toys)
    petState.toys=toys
    for(const k of petState.kittens){
      if(k.action==='playing'&&!toys.includes(k.plan.toy))kitAction(k,'idle',now,k.plan.rest)
    }
  }
  if(petState.mode===mode&&petState.node===pet)return
  clearInterval(petState.timer)
  Object.assign(petState,{mode,node:pet,kittens:[],timer:0})
  pet.hidden=!on
  pet.setAttribute('data-mode',mode)
  $('pet-label').textContent='おつかれさまです'
  if(!on)return
  petState.kittens=companions.map(c=>{
    const plan=kitRoutines[c.id]
    const k={...c,plan,phase:0,cheer:null,element:pet.querySelector?.(`[data-cat="${c.id}"]`)}
    kitAction(k,'idle',now,plan.start+kitRandom(900))
    return k
  })
  petState.timer=setInterval(tickCat,160)
}
function kitTick(k,now,active){
  if(k.cheer&&now>=k.cheer.at){
    k.caption=k.cheer.text
    k.cheer=null
    if(k.action==='delighted'&&k.element){
      k.element.setAttribute('data-motion','idle')
      void k.element.getBoundingClientRect?.()
    }
    kitAction(k,'delighted',now,1800)
    return
  }
  if(!active&&k.action!=='delighted'){
    if(k.action!=='idle')kitAction(k,'idle',now,k.plan.rest)
    return
  }
  if(now<k.next)return
  if(k.action!=='idle'){
    kitAction(k,'idle',now,k.plan.rest+kitRandom(3200))
    return
  }
  const {moves,toy}=k.plan
  let action=moves[k.phase++%moves.length]
  if(action==='playing'&&!petState.toys.includes(toy))action=moves[k.phase++%moves.length]
  // Keep a cat in its own lane if a sibling already has the same idea.
  if(petState.kittens.some(other=>other!==k&&other.action===action)){
    k.phase--
    k.next=now+650+kitRandom(1700)
    return
  }
  kitAction(k,action,now,kitTiming[action]+(action==='asleep'?kitRandom(5500):0))
}
function tickCat(){
  const pet=$('pet')
  if(document.hidden||!pet||pet!==petState.node||pet.hidden)return
  const now=Date.now(),active=petState.mode==='walk'&&!kitReduce?.matches
  let speaking
  for(const k of petState.kittens){
    kitTick(k,now,active)
    if(k.action==='delighted'&&(!speaking||speaking.started<=k.started))speaking=k
  }
  const label=$('pet-label'),caption=speaking?.caption||'おつかれさまです'
  if(label.textContent!==caption)label.textContent=caption
}
function delight(message,id){
  const pet=$('pet')
  if(!pet||pet.hidden||pet!==petState.node)return
  const now=Date.now(),kittens=petState.kittens
  const chosen=kittens.find(k=>k.id===id)
  if(id&&!chosen)return
  const first=chosen?0:kitRandom(kittens.length)
  for(let i=0;i<kittens.length;i++){
    const k=kittens[(i+first)%kittens.length]
    if(chosen&&chosen!==k)continue
    const delay=i&&!chosen&&!kitReduce?.matches?i*350+kitRandom(140):0
    k.cheer={at:now+delay,text:message||(chosen?k.name+'　'+k.voice:'みんなでごろごろ')}
  }
  tickCat()
}
