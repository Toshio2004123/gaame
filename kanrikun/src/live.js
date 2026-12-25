const Data=(()=>{
  let events=null,callback,safetyTimer=null,lastPulse=0,signal='接続中'
  function connection(){return signal}
  function status(label){
    signal=label
    const badge=document.getElementById('signal')
    if(badge)badge.textContent=signal
  }
  async function request(route,value,file){
    const opts={cache:'no-store',credentials:'same-origin'}
    if(file)Object.assign(opts,{method:'POST',headers:{'x-kanri':'1','x-file-name':encodeURIComponent(file.name),'content-type':file.type||'application/octet-stream'},body:file})
    else if(value)Object.assign(opts,{method:'POST',headers:{'x-kanri':'1','content-type':'application/json'},body:JSON.stringify(value)})
    if(opts.headers&&db)opts.headers['x-kanri-user']=me()
    const res=await fetch('/api/'+route,opts)
    if(res.status===413)throw new Error('ファイルまたは本文がサーバーの受信上限を超えました。分割してお試しください。')
    if(!res.ok&&res.status===401&&route!=='login')callback?.()
    const data=await res.json().catch(()=>{throw new Error('サーバーと通信できません。接続を確認して再度お試しください。')})
    if(!res.ok)throw Object.assign(new Error(data.error||'保存できませんでした。'),{status:res.status})
    return data
  }
  function listen(fn){
    callback=fn
    events?.close();events=null;clearInterval(safetyTimer);lastPulse=0
    if(!fn)return
    if(typeof EventSource!=='undefined'){
      events=new EventSource('/api/events')
      const pulse=()=>{lastPulse=Date.now();status('自動更新')}
      events.onmessage=()=>{pulse();fn()}
      events.addEventListener('pulse',pulse)
      events.addEventListener('reconnect',()=>fn())
      events.onerror=()=>{if(Date.now()-lastPulse>6500)status('再接続中')}
      events.addEventListener('logout',()=>{events?.close();fn()})
    }
    safetyTimer=setInterval(()=>{
      if(!document.hidden&&Date.now()-lastPulse>6000){
        status(navigator.onLine?'定期更新':'オフライン')
        fn()
      }
    },4000)
  }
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
