self.addEventListener('install',function(){self.skipWaiting()});
self.addEventListener('activate',function(e){e.waitUntil(clients.claim())});
self.addEventListener('fetch',function(e){var r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
 e.respondWith(fetch(r).then(function(res){var cp=res.clone();caches.open('bw-v1').then(function(c){c.put(r,cp)});return res}).catch(function(){return caches.match(r)}))});
