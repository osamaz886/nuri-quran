const VER='nuri-quran-v3';
const SHELL=['./','./index.html','./manifest.json','./icon-192.png','./icon-512.png'];
/* قۆناغی ١: فایلە سەرەکییەکان یەکسەر لە یەکەم جاردا */
self.addEventListener('install',e=>{e.waitUntil(caches.open(VER).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VER).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
const put=(r,res)=>{if(res.ok||res.type==='opaque'){const cp=res.clone();caches.open(VER).then(c=>c.put(r,cp))}return res};
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET'||r.headers.has('range'))return;
  const u=new URL(r.url);
  if(u.origin===location.origin){
    const isPage=r.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('.html');
    if(isPage){e.respondWith(fetch(r).then(res=>put(r,res)).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('./index.html'))));return}   // پەڕە: یەکەم ئینتەرنێت، تاکو نوێکردنەوەکان دەربکەون
    e.respondWith(caches.match(r,{ignoreSearch:true}).then(m=>m||fetch(r).then(res=>put(r,res))));
    return;
  }
  e.respondWith(fetch(r).then(res=>put(r,res)).catch(()=>caches.match(r)));
});
