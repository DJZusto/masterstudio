const CACHE='masterstudio-v9.1.0-37';
const ASSETS=['./intro/studio/index-hd/ko-daw-small.webp','./intro/studio/index-hd/ko-daw-preview.webp','./intro/studio/index-hd/ko-d_mini-small.webp','./intro/studio/index-hd/ko-d_mini-preview.webp','./intro/studio/index-hd/ko-d_pro-small.webp','./intro/studio/index-hd/ko-d_pro-preview.webp','./intro/studio/index-hd/ko-restore-small.webp','./intro/studio/index-hd/ko-restore-preview.webp','./intro/studio/index-hd/ko-d_an-small.webp','./intro/studio/index-hd/ko-d_an-preview.webp','./intro/studio/index-hd/ko-d_tools-small.webp','./intro/studio/index-hd/ko-d_tools-preview.webp','./intro/studio/index-hd/ko-decks-small.webp','./intro/studio/index-hd/ko-decks-preview.webp','./intro/studio/index-hd/ko-d_lyric-small.webp','./intro/studio/index-hd/ko-d_lyric-preview.webp','./intro/studio/index-hd/en-daw-small.webp','./intro/studio/index-hd/en-daw-preview.webp','./intro/studio/index-hd/en-d_mini-small.webp','./intro/studio/index-hd/en-d_mini-preview.webp','./intro/studio/index-hd/en-d_pro-small.webp','./intro/studio/index-hd/en-d_pro-preview.webp','./intro/studio/index-hd/en-restore-small.webp','./intro/studio/index-hd/en-restore-preview.webp','./intro/studio/index-hd/en-d_an-small.webp','./intro/studio/index-hd/en-d_an-preview.webp','./intro/studio/index-hd/en-d_tools-small.webp','./intro/studio/index-hd/en-d_tools-preview.webp','./intro/studio/index-hd/en-decks-small.webp','./intro/studio/index-hd/en-decks-preview.webp','./intro/studio/index-hd/en-d_lyric-small.webp','./intro/studio/index-hd/en-d_lyric-preview.webp','./intro/studio/covers/quick-ko.png','./intro/studio/covers/quick-en.png','./intro/studio/edition/rain.webp','./intro/studio/edition/bloom.webp','./intro/studio/edition/shore.webp','./intro/codec/lame-1.2.1.min.js','./intro/v70/amber.png','./intro/v70/brass.png','./intro/v70/ebony.png','./intro/v70/fet.png','./intro/v70/finish.png','./intro/v70/grips.png','./intro/v70/ocean.png','./intro/v70/platter.png','./intro/v70/ruby.png','./intro/v70/silver.png','./intro/v70/step.png','./intro/v70/transport.png','./intro/v70/walnut.png','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./intro/v8/logo.svg','./intro/studio/edition/b.webp','./intro/studio/edition/d_result.webp','./intro/studio/edition/eq.webp','./intro/studio/edition/jacket.webp','./intro/studio/edition/listen.webp','./intro/studio/edition/rooms.js','./intro/studio/edition/type0.svg','./intro/studio/edition/type1.svg','./intro/studio/edition/type2.svg','./intro/studio/edition/type3.svg','./intro/studio/edition/type4.svg','./intro/studio/edition/type5.svg','./intro/studio/edition/type6.svg','./intro/studio/edition/type7.svg'];

ASSETS.push('./intro/studio/new-year-01/disc.webp','./intro/studio/new-year-01/metal.webp');
// Stage the DAW entry and its changed dependencies together. The previous
// worker keeps serving users if installation fails part way through.
const scope=new URL(self.registration.scope);
const dawDir=new URL('daw/',scope);
const dawEntry=new URL('index.html',dawDir).href;
const dawFiles=new Set([
 'src/ui/web-02.css?v=fit01',
 'src/ui/workspace-language.js?v=fit01b',
 'src/ui/daw-app.js?v=fit01c'
].map(path=>new URL(path,dawDir).href));
self.addEventListener('install',e=>{
 const files=ASSETS.map(path=>
  path==='./index.html'||path==='./intro/studio/edition/rooms.js'?new Request(path,{cache:'reload'}):path
 );
 for(const url of [dawEntry,...dawFiles])files.push(new Request(url,{cache:'reload',redirect:'error'}));
 e.waitUntil(caches.open(CACHE).then(c=>c.addAll(files)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',e=>{
 e.waitUntil(caches.keys().then(keys=>Promise.all(keys
  .filter(k=>/^masterstudio-v[0-9.]+-\d+$/.test(k)&&k!==CACHE)
  .map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

const shell=new URL('index.html',scope).href;
const rooms=new URL('intro/studio/edition/rooms.js',scope).href;

// An independent DAW release can precede the next main shell. Refresh the
// canonical public HTML off the navigation path, never caching a failed body.
async function refreshDawEntry(){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),5000);
 try{
  const cache=await caches.open(CACHE);
  const res=await fetch(dawEntry,{cache:'no-cache',redirect:'error',signal:controller.signal});
  if(res.status===200&&/^text\/html\b/i.test(res.headers.get('content-type')||'')&&
    !/no-store/i.test(res.headers.get('cache-control')||''))await cache.put(dawEntry,res);
 }catch(_){/* Keep the complete installed entry on slow or interrupted connections. */}
 finally{clearTimeout(timer)}
}
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==scope.origin||req.headers.has('range'))return;
 const doc=req.mode==='navigate';
 const dawPage=doc&&(url.pathname===dawDir.pathname||url.pathname===new URL(dawEntry).pathname)
  &&[...url.searchParams.keys()].every(k=>k==='from'||k==='lesson'||k==='lang');
 if(dawPage||dawFiles.has(url.href)){
  const saved=caches.match(dawPage?dawEntry:req,{cacheName:CACHE}).catch(()=>null);
  e.respondWith(saved.then(hit=>hit||fetch(req)));
  if(dawPage)e.waitUntil(saved.then(hit=>hit&&refreshDawEntry()));
  return;
 }
 const main=doc&&(url.pathname===scope.pathname||url.pathname===new URL(shell).pathname);
 // Both independent web consoles request the same header with a version query.
 // Keep one offline entry, including when the first visit was to the main app.
 const sharedHeader=url.href===rooms||url.href===rooms+'?v=15';
 const key=main?shell:sharedHeader?rooms:req;
 const response=sharedHeader?fetch(req,{cache:'no-cache'}):fetch(req);
 // Keep the cache write alive without delaying delivery of large assets.
 e.waitUntil(response.then(res=>{
  if(res.status!==200||res.redirected||/no-store/i.test(res.headers.get('cache-control')||''))return;
  const copy=res.clone();
  return caches.open(CACHE).then(c=>c.put(key,copy));
 }).catch(()=>{}));
 e.respondWith(response.catch(async()=>{
  const hit=await caches.match(key,{cacheName:CACHE}).catch(()=>null);
  if(hit)return hit;
  // Keep both languages available offline without preloading all large images.
  if(url.pathname.startsWith(scope.pathname+'intro/studio/index-hd/')){
   const fallback=url.href.replace(/-card\.webp$/,'-small.webp').replace(/-full\.webp$/,'-preview.webp');
   if(fallback!==url.href){
    const compact=await caches.match(fallback,{cacheName:CACHE}).catch(()=>null);
    if(compact)return compact;
   }
  }
  const message=doc?'이 작업실을 열려면 인터넷에 연결하고 새로고침해 주세요.\nReconnect and reload to open this workspace.':'Offline';
  return new Response(message,{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
 }));
});
