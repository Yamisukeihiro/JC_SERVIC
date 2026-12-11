// Retire only the old static cache, not the user's data.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('jc-local-static-'))await caches.delete(k);const windows=await self.clients.matchAll({type:'window'});await self.registration.unregister();for(const client of windows)if(new URL(client.url).pathname.startsWith('/manager/local/'))await client.navigate('/manager/').catch(()=>{});})()));
