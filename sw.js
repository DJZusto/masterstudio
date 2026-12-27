const CACHE='masterstudio-v8.6.1-1';
const ASSETS=['./intro/codec/lame-1.2.1.min.js','./intro/v70/amber.png','./intro/v70/brass.png','./intro/v70/ebony.png','./intro/v70/fet.png','./intro/v70/finish.png','./intro/v70/grips.png','./intro/v70/mix.png','./intro/v70/ocean.png','./intro/v70/platter.png','./intro/v70/ruby.png','./intro/v70/silver.png','./intro/v70/step.png','./intro/v70/transport.png','./intro/v70/walnut.png','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./intro/v8/logo.svg','./intro/studio/day-studio.jpg','./intro/studio/daw-session.png'];

self.addEventListener('install',e=>{
 e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).catch(()=>{}));
 self.skipWaiting();
});

self.addEventListener('activate',e=>{
 e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))));
 self.clients.claim();
});

self.addEventListener('fetch',e=>{
 const req=e.request;
 if(req.method!=='GET')return;
 const url=new URL(req.url);
 if(url.origin!==location.origin)return;
 e.respondWith(
  fetch(req).then(res=>{
   if(res&&res.ok){const cp=res.clone();caches.open(CACHE).then(c=>c.put(req,cp)).catch(()=>{})}
   return res;
  }).catch(()=>caches.match(req).then(m=>m||caches.match('./index.html')))
 );
});
