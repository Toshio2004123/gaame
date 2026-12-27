const Data=(()=>{
  let watcher=null,signal='接続中',away=false
  let online=typeof navigator==='undefined'||navigator.onLine!==false
  const minute=60000
  function connection(){return signal}
  function status(label){
    if(signal===label)return
    signal=label
    const badge=document.getElementById('signal')
    if(badge)badge.textContent=signal
  }
  async function request(route,value,file){
    const owner=watcher,opts={cache:'no-store',credentials:'same-origin'}
    if(file)Object.assign(opts,{method:'POST',headers:{'x-kanri':'1','x-file-name':encodeURIComponent(file.name),'x-file-size':String(file.size),'content-type':file.type||'application/octet-stream'},body:file})
    else if(value)Object.assign(opts,{method:'POST',headers:{'x-kanri':'1','content-type':'application/json'},body:JSON.stringify(value)})
    if(opts.headers&&db)opts.headers['x-kanri-user']=me()
    const res=await fetch('/api/'+route,opts)
    if(res.status===401&&route!=='login'){
      // Never let an expired /view start an endless chain of new /view requests.
      if(route==='view')return {auth:false,setup:false}
      if(owner===watcher)owner?.expired()
    }
    const quotaError=res.status===413?'ファイルまたは本文がサーバーの受信上限を超えました。分割してお試しください。':
      res.status===507?'添付の保存容量が足りません。管理者にご相談ください。':''
    const data=await res.json().catch(()=>{
      throw Object.assign(new Error(quotaError||'サーバーと通信できません。接続を確認して再度お試しください。'),{status:res.status})
    })
    if(!res.ok)throw Object.assign(new Error(data?.error||quotaError||'保存できませんでした。'),{status:res.status})
    return data
  }

  // A single subscription belongs to the active account and visible page.
  // Native EventSource handles normal rotation and forwards Last-Event-ID.
  function observe(refresh){
    let stream=null,timer=null,watchdog=null,running=false,retryAt=0
    function disconnect(){
      clearTimeout(watchdog)
      const stale=stream
      stream=null
      stale?.close()
    }
    function stop(){
      running=false
      clearTimeout(timer)
      disconnect()
    }
    function schedule(){
      clearTimeout(timer)
      if(!running)return
      // Occasional checks catch failed views, clock boundaries and missed updates.
      timer=setTimeout(()=>{
        if(!running)return
        if(!stream)connect()
        schedule()
        refresh()
      },stream?5*minute:minute)
    }
    function fallback(){
      disconnect()
      retryAt=Date.now()+15*minute
      status('定期更新')
      schedule()
    }
    function expired(){
      if(!running)return
      fallback()
      refresh()
    }
    function connect(){
      if(typeof EventSource==='undefined'||Date.now()<retryAt){status('定期更新');return}
      status('接続中')
      let source
      try{stream=source=new EventSource('/api/events')}
      catch{fallback();return}
      let firstPulse=null
      const current=()=>running&&stream===source
      function arm(){
        clearTimeout(watchdog)
        watchdog=setTimeout(()=>{if(current())fallback()},16000)
      }
      function pulse(){
        if(!current())return
        firstPulse??=Date.now()
        status('自動更新')
        arm()
      }
      arm()
      source.onmessage=()=>{if(current()){pulse();refresh()}}
      source.addEventListener('pulse',pulse)
      source.addEventListener('reconnect',()=>{if(current())fallback()})
      source.addEventListener('logout',()=>{if(current())expired()})
      source.onerror=()=>{
        if(!current())return
        // Refused, silently buffered, or repeatedly cut short by a proxy.
        // Explicitly close it so the browser cannot retry every few seconds.
        if(source.readyState===2||firstPulse===null||Date.now()-firstPulse<20000){
          fallback()
          return
        }
        firstPulse=null
      }
    }
    function resume(initial=false,reset=false){
      if(reset)retryAt=0
      if(document.hidden||away||!online){
        stop()
        status(online?'一時停止中':'オフライン')
        return
      }
      if(running)return
      running=true
      connect()
      schedule()
      if(!initial)refresh()
    }
    return {resume,stop,expired}
  }
  function listen(fn){
    watcher?.stop()
    watcher=fn?observe(fn):null
    if(watcher)watcher.resume(true)
    else signal='接続中'
  }
  document.addEventListener('visibilitychange',()=>watcher?.resume())
  window.addEventListener('pagehide',()=>{away=true;watcher?.resume()})
  window.addEventListener('pageshow',()=>{away=false;watcher?.resume()})
  window.addEventListener('offline',()=>{online=false;watcher?.resume()})
  window.addEventListener('online',()=>{online=true;watcher?.resume(false,true)})
  const load=()=>request('view')
  async function act(a,files=[],progress=()=>{}){
    const ids=[]
    for(const f of files){progress(ids.length+1,files.length);ids.push((await request('file',null,f)).id)}
    return request('mutate',{...a,fileIds:ids})
  }
  async function file(key){
    const res=await fetch('/api/file/'+key,{cache:'no-store'})
    if(!res.ok)throw new Error('このファイルを表示できません。')
    return res.blob()
  }
  const team=a=>request('team',a)
  return {connection,boot:load,load,listen,act,file,request,team}
})()
