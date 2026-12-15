const VER='nuri-quran-v5';
const SHELL=['./','./index.html','./manifest.json','./icon-192.png','./icon-512.png'];
/* قۆناغی ١: فایلە سەرەکییەکان یەکسەر لە یەکەم جاردا */
self.addEventListener('install',e=>{e.waitUntil(caches.open(VER).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VER).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
const put=(r,res)=>{if(res.ok||res.type==='opaque'){const cp=res.clone();caches.open(VER).then(c=>c.put(r,cp)).catch(()=>{})}return res};
/* دەنگ: داواکاری Range لە فایلی هەڵگیراوەوە وەڵام دەدرێتەوە (بۆ کارکردنی بێ ئینتەرنێت) */
async function ranged(r){
  const m=await caches.match(r.url);
  if(!m||m.type==='opaque')return fetch(r);
  const buf=await m.arrayBuffer(),L=buf.byteLength,h=/bytes=(\d*)-(\d*)/.exec(r.headers.get('range')||'');
  if(!h)return fetch(r);
  let st,en;
  if(h[1]===''){st=Math.max(0,L-(+h[2]||0));en=L-1}else{st=+h[1];en=h[2]===''?L-1:Math.min(+h[2],L-1)}
  if(st>=L)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+L}});
  return new Response(buf.slice(st,en+1),{status:206,statusText:'Partial Content',headers:{'Content-Type':m.headers.get('Content-Type')||'audio/mpeg','Content-Range':'bytes '+st+'-'+en+'/'+L,'Content-Length':String(en-st+1)}})
}
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET')return;
  if(r.headers.has('range')){e.respondWith(ranged(r));return}
  const u=new URL(r.url);
  if(u.origin===location.origin){
    const isPage=r.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('.html')||u.pathname.endsWith('.json');
    if(isPage){e.respondWith(fetch(r).then(res=>put(r,res)).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('./index.html'))));return}
    e.respondWith(caches.match(r,{ignoreSearch:true}).then(m=>m||fetch(r).then(res=>put(r,res))));
    return;
  }
  if(/\.mp3($|\?)/.test(u.pathname+u.search)){                      /* دەنگ: یەکەم کاش */
    e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>put(r,res))));return}
  e.respondWith(fetch(r).then(res=>put(r,res)).catch(()=>caches.match(r)));
});
