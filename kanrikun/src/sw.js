// No fetch handler, no caches and no user data on the lock screen.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('push',event=>{
 event.waitUntil(self.registration.showNotification('かんりくん',{
   body:'新しいお知らせがあります。ログインしてご確認ください。',
   icon:'/icon-192.png',lang:'ja',tag:'kanrikun-bell',renotify:true
 }))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil((async()=>{
   const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
   for(const client of windows){
     const url=new URL(client.url)
     if(url.origin!==self.location.origin||url.pathname!=='/')continue
     await client.focus()
     client.postMessage({type:'open-notifications'})
     return
   }
   await self.clients.openWindow('/')
 })())
})
