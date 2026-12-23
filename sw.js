// The build assigns a separate, complete cache to every revision and site path.
const scope=self.registration.scope;
const prefix='tokyo-owners:'+scope+':';
const revision='8b6b8a1ec90cef13';
const bucket=prefix+revision;
const assets={"manifest.webmanifest":"efadcaee46e8fe27e702aa1cb300206f92ad7c6c6a42b0f7676cfb02cc91cf83","icons/180.png":"eefea2e21e243df730f2af92ffc72c3a2d020be0696e1df706b640b4798bb34b","icons/192.png":"2d4967ce849f9fd4f2836c196d83f7eeae32cdd8b1af5130eac7dfd8245ea312","icons/512.png":"33889337761f963f186dec98f5c46e1925c1614ea9112ba6eb5d3f5943eb8e0f","icons/maskable.png":"168055885475a56e5c598133669e0d522ce91e25a4487d3a9366c7e0252b6afa","index.html":"af3e9aff4ba106cc74533dee755f9a4784c2647f75c16ebd538f1c68db387539"};
const urls=new Map(Object.keys(assets).map(file=>[new URL(file,scope).href,file]));

async function install(){
  const cache=await caches.open(bucket);
  try{
    // Never cache a redirect, sign-in page, or files from an unfinished deploy.
    for(const [url,key] of urls){
      const res=await fetch(url,{cache:'reload',redirect:'error',credentials:'same-origin'});
      if(!res.ok||res.redirected)throw Error(key);
      const bytes=await res.clone().arrayBuffer();
      const digest=await crypto.subtle.digest('SHA-256',bytes);
      const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
      if(hex!==assets[key])throw Error(key);
      await cache.put(url,res);
    }
  }catch(error){
    await caches.delete(bucket);
    throw error;
  }
  await self.skipWaiting();
}
self.addEventListener('install',event=>event.waitUntil(install()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()){
    if(name!==bucket&&name.startsWith(prefix))await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('message',event=>{
  if(event.data!=='game-status'||!event.ports[0])return;
  event.waitUntil((async()=>{
    const cache=await caches.open(bucket);
    const ready=(await cache.keys()).length===urls.size;
    event.ports[0].postMessage({ready,revision});
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||req.headers.has('range'))return;
  const url=new URL(req.url);
  url.hash='';
  if(url.search==='?app=1')url.search='';
  // Only the exact game and icon paths. Room requests, downloads and other
  // websites always bypass this worker, even on a shared hosting domain.
  const href=url.href===scope?new URL('index.html',scope).href:url.href;
  if(!urls.has(href))return;
  event.respondWith((async()=>{
    const hit=await caches.match(href,{cacheName:bucket});
    return hit||fetch(req);
  })());
});
