import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import Core from '../src/core.js'

// Deterministic per-cat scheduling and independent response tests without a live workspace.
let now=0,done=0,runs=0
const create=()=>({attributes:{},setAttribute(k,v){this.attributes[k]=v}})
const cats=['mugi','hachi','mike']
const nodes=Object.fromEntries([...cats,'pet','cat-switch','pet-label','svg'].map(k=>[k,create()]))
nodes.pet.querySelector=selector=>selector==='.pet-art'?nodes.svg:nodes[selector.match(/data-cat="([^"]+)"/)?.[1]]
const actions=()=>cats.map(id=>nodes[id].attributes['data-motion'])
const reduce={matches:false},db={me:'me',items:[],catGear:'auto'}
const scope={
  $:id=>nodes[id],window:{matchMedia:()=>reduce},document:{hidden:false},db,
  Core:{...Core,progress:()=>({done})},Date:{now:()=>now},Math:{floor:Math.floor,random:()=>.25},
  setInterval:()=>++runs,clearInterval:()=>runs=0
}
const engine=['social','cat'].map(f=>readFileSync('src/'+f+'.js','utf8')).join('\n')
const {syncCat,tabby,petState,tickCat,delight}=runInNewContext(engine+'\n;({syncCat,tabby,petState,tickCat,delight})',scope)
const advance=ms=>{now+=ms;tickCat()}
syncCat('walk')
assert.equal(runs,1)
assert.equal(new Set(petState.kittens.map(k=>k.next)).size,3)
assert.match(tabby(),/data-toys=""/)
advance(6000)
assert.deepEqual(actions(),['walking','watching','asleep'])
const state=petState.kittens,clone=s=>JSON.stringify(s)
const mugi=clone(state[0]),mike=clone(state[2])
delight('','hachi')
assert.deepEqual(actions(),['walking','delighted','asleep'])
assert.match(nodes['pet-label'].textContent,/ハチ/)
assert.equal(clone(state[0]),mugi)
assert.equal(clone(state[2]),mike)
syncCat('walk')
assert.equal(petState.kittens,state)
advance(2100)
assert.deepEqual(actions(),['walking','idle','asleep'])
delight('お疲れさま！')
assert.equal(actions().filter(a=>a==='delighted').length,1)
advance(510)
assert.equal(actions().filter(a=>a==='delighted').length,2)
advance(510)
assert.equal(actions().filter(a=>a==='delighted').length,3)
for(const [n,gear] of [[0,''],[1,'ball'],[3,'ball flower'],[5,'ball flower crown']]){
  done=n;syncCat('walk')
  assert.equal(nodes.svg.attributes['data-toys'],gear)
}
const observed=cats.map(()=>new Set())
for(let j=0;j<2000;j++){
  advance(160)
  const moving=actions().filter(a=>!['delighted','idle'].includes(a))
  assert.equal(new Set(moving).size,moving.length)
  actions().forEach((a,i)=>observed[i].add(a))
}
for(const seen of observed)for(const act of ['walking','playing','stretching','asleep','watching'])assert(seen.has(act))
db.catGear='flower';syncCat('walk')
assert.equal(nodes.svg.attributes['data-toys'],'flower')
db.catGear='none';syncCat('walk')
assert.equal(nodes.svg.attributes['data-toys'],'')
reduce.matches=true
advance(3000)
assert.deepEqual(actions(),['idle','idle','idle'])
reduce.matches=false
syncCat('sit')
advance(30000)
assert.deepEqual(actions(),['idle','idle','idle'])
syncCat('off')
assert(nodes.pet.hidden)
assert.equal(runs,0)
assert.equal(petState.kittens.length,0)
delight('','mike')
assert.deepEqual(actions(),['idle','idle','idle'])
syncCat('walk')
assert.equal(runs,1)
advance(6000)
assert.deepEqual(actions(),['walking','watching','asleep'])
delight('','mike')
advance(500)
delight('','mugi')
assert.deepEqual(actions(),['delighted','watching','delighted'])
advance(1400)
assert.deepEqual(actions(),['delighted','watching','idle'])
advance(500)
assert.deepEqual(actions(),['idle','watching','idle'])
console.log('Independent kitten routines, taps, staggered celebrations, gear unlocks and reduced-motion/sit/off settings OK')
