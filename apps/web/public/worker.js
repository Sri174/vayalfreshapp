self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()))
self.addEventListener("activate",event=>event.waitUntil((async()=>{
await self.clients.claim()
for(const client of await self.clients.matchAll({type:"window"}))client.postMessage({type:"vf-updated"})
})()))
self.addEventListener("push",event=>{
const body=event.data?.text()||"A Vayal Fresh update is available"
event.waitUntil(self.registration.showNotification("Vayal Fresh",{body,icon:"/farmer.png"}))
})
self.addEventListener("notificationclick",event=>{
event.notification.close()
event.waitUntil(self.clients.openWindow("/shop"))
})
