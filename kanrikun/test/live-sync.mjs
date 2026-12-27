// Simulate browser events and time with no server or outbound connections.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync('src/live.js','utf8')
const second=1000,minute=60*second,day=8*60*minute
function target(){
  const listeners=new Map()
  return {
    addEventListener(name,fn){listeners.set(name,fn)},
    fire(name,event={}){listeners.get(name)?.(event)}
  }
}
function fixture(mode='manual'){
  let clock=0,serial=0,refreshes=0,connections=0
  const jobs=new Map(),sources=[],badge={}
  const document={...target(),getElementById:()=>badge,hidden:false},window=target()
  function later(fn,delay){
    const id=++serial
    jobs.set(id,{at:clock+delay,fn})
    return id
  }
  function advance(delta){
    const end=clock+delta
    let iterations=0
    while(jobs.size){
      assert.ok(++iterations<100000,'runaway reconnect loop')
      const [id,job]=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0]
      if(job.at>end)break
      jobs.delete(id)
      clock=job.at
      job.fn()
    }
    clock=end
  }
  class FakeEventSource{
    constructor(path){
      assert.equal(path,'/api/events')
      if(mode==='throws')throw Error('unavailable')
      Object.assign(this,target(),{closed:false,readyState:1})
      sources.push(this)
      const open=()=>{
        if(this.closed)return
        connections++
        if(mode==='blocked'){this.onerror();return}
        if(mode!=='healthy')return
        this.readyState=1
        // Only the first connection gets an initial update. Native reconnects
        // keep the source instance and the last event ID.
        if(!this.updated){this.updated=true;this.onmessage({data:'update'})}
        for(let i=0;i<15;i++)later(()=>{if(!this.closed)this.fire('pulse')},i*4000)
        later(()=>{
          if(this.closed)return
          this.readyState=0
          this.onerror()
          later(open,1500)
        },56000)
      }
      later(open,0)
    }
    close(){this.closed=true;this.readyState=2}
  }
  const context={
    document,window,navigator:{onLine:true},Date:{now:()=>clock},
    EventSource:mode==='missing'?undefined:FakeEventSource,
    setTimeout:later,clearTimeout:id=>jobs.delete(id),
    db:{},me:()=>'me',fetch:()=>{throw Error('Unexpected fetch')}
  }
  const data=runInNewContext(source+'\nData',context)
  const watch=()=>data.listen(()=>{refreshes++})
  watch()
  return {
    data,watch,context,sources,advance,document,window,
    get refreshes(){return refreshes},
    get connection(){return badge.textContent},
    get counts(){return [connections,refreshes]},
    get pending(){return jobs.size},
    get last(){return sources.at(-1)},
    hide(value){document.hidden=value;document.fire('visibilitychange')}
  }
}

// 8h with an already loaded page. No background timers for hidden pages.
const healthy=fixture('healthy'),blocked=fixture('blocked')
for(const f of [healthy,blocked]){
  f.advance(day-1)
  const [streams,view]=f.counts
  assert((streams+view)*10<8000)
  f.data.listen(null)
  f.advance(2*minute)
  assert.equal(f.pending,0)
}
assert.deepEqual(healthy.counts,[501,96])
assert.equal(healthy.sources.length,1)
assert.deepEqual(blocked.counts,[32,479])
assert(blocked.sources.every(s=>s.closed))
for(const mode of ['missing','throws']){
  const f=fixture(mode)
  f.advance(day-1)
  assert.equal(f.refreshes,479)
  assert.equal(f.connection,'定期更新')
}

const f=fixture()
const first=f.last
first.fire('pulse')
assert.equal(f.connection,'自動更新')
first.onmessage({data:'update'})
assert.equal(f.refreshes,1)
f.hide(true)
assert(first.closed)
first.onmessage({})
first.fire('logout')
first.onerror()
f.advance(2*day)
assert.equal(f.refreshes,1)
assert.equal(f.pending,0)
f.hide(false)
f.window.fire('pageshow')
assert.equal(f.refreshes,2)
const secondSource=f.last
assert.notEqual(first,secondSource)
f.window.fire('offline')
assert.equal(f.connection,'オフライン')
assert(secondSource.closed)
f.advance(2*day)
assert.equal(f.refreshes,2)
f.window.fire('online')
assert.equal(f.refreshes,3)
assert.notEqual(f.last,secondSource)
f.window.fire('pagehide')
assert(f.last.closed)
f.window.fire('pageshow',{persisted:true})
assert.equal(f.refreshes,4)
const stale=f.last
f.watch()
stale.onmessage()
stale.fire('logout')
assert.equal(f.refreshes,4)
f.last.fire('logout')
assert(f.last.closed)
assert.equal(f.refreshes,5)
f.data.listen(null)
f.advance(day)
assert.equal(f.pending,0)
assert.equal(f.refreshes,5)

const stalled=fixture()
stalled.advance(16001)
assert(stalled.last.closed)
assert.equal(stalled.connection,'定期更新')
stalled.advance(minute)
assert.equal(stalled.refreshes,1)
stalled.hide(true)
stalled.hide(false)
assert.equal(stalled.sources.length,1)
stalled.window.fire('offline')
stalled.window.fire('online')
assert.equal(stalled.sources.length,2)
stalled.last.fire('pulse')
assert.equal(stalled.connection,'自動更新')
stalled.last.fire('reconnect')
assert(stalled.last.closed)
stalled.advance(minute)
assert.equal(stalled.refreshes,4)

const auth=fixture()
const unauthorized={status:401,ok:false,json:async()=>({error:'expired'})}
auth.context.fetch=async()=>unauthorized
assert.equal((await auth.data.load()).auth,false)
assert.equal(auth.refreshes,0)
const old=auth.data.request('password',{})
auth.watch()
await assert.rejects(old,/expired/)
assert.equal(auth.refreshes,0)
assert(!auth.last.closed)
await assert.rejects(auth.data.request('password',{}),/expired/)
assert.equal(auth.refreshes,1)
assert(auth.last.closed)

for(const code of [413,507]){
  auth.context.fetch=async(path,opts)=>{
    assert.equal(path,'/api/file')
    assert.equal(opts.headers['x-file-size'],'1234')
    return {ok:false,status:code,json:async()=>({error:'サーバーからの説明'})}
  }
  await assert.rejects(auth.data.act({},[{name:'f',size:1234}]),{message:'サーバーからの説明',status:code})
  auth.context.fetch=async()=>({ok:false,status:code,json:async()=>{throw Error('Invalid HTML')}})
  await assert.rejects(auth.data.request('file'),e=>e.status===code&&/容量|受信上限/.test(e.message))
}
console.log('Live sync checks OK. 8h idle × 10 tabs: 5,970 with SSE, 5,110 with SSE refused. Offline, stale sessions and upload errors OK.')
