/* نووری قورئان - Service Worker  (وەشان 1.1.0)
   هەر جارێک ئەپەکە نوێ دەکەیتەوە، ژمارەی VERSION بگۆڕە تا بانەری «وەشانی نوێ» دەربکەوێت */
const VERSION='1.1.0';
const SHELL_CACHE='noori-v'+VERSION;
const API_CACHE='noori-api-v1';
const SHELL=['./','index.html','manifest.json','icon-192.png','icon-512.png','tanween.json'];
const AUDIO_HOSTS=['everyayah.com','verses.quran.com','audio.qurancdn.com','mp3quran.net'];
const API_HOSTS=['api.quran.com','fonts.googleapis.com','fonts.gstatic.com'];

self.addEventListener('install',e=>{
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL_CACHE).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))));
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    for(const k of await caches.keys()){
      if(k.startsWith('noori-v')&&k!==SHELL_CACHE)await caches.delete(k);   /* تەنها وەشانە کۆنەکانی ئەپ؛ دەنگە داگیراوەکان ناسڕدرێنەوە */
    }
    await self.clients.claim();
  })());
});

const isAudioHost=h=>AUDIO_HOSTS.some(a=>h===a||h.endsWith('.'+a));

/* وەڵامی پارچە (Range) - پێویستە بۆ ئەوەی دەنگ بێ ئینتەرنێت لێبدرێت */
async function ranged(req,res){
  const h=req.headers.get('range');
  if(!h)return res;
  const buf=await res.arrayBuffer(),len=buf.byteLength,m=/bytes=(\d*)-(\d*)/.exec(h);
  if(!m)return new Response(buf,{status:200,headers:{'Content-Type':res.headers.get('Content-Type')||'audio/mpeg','Content-Length':String(len)}});
  let s,e;
  if(m[1]===''){s=Math.max(0,len-(+m[2]||0));e=len-1}else{s=+m[1];e=m[2]?+m[2]:len-1}
  e=Math.min(e,len-1);
  if(s>e||s>=len)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+len}});
  return new Response(buf.slice(s,e+1),{status:206,statusText:'Partial Content',headers:{
    'Content-Type':res.headers.get('Content-Type')||'audio/mpeg',
    'Content-Range':`bytes ${s}-${e}/${len}`,
    'Content-Length':String(e-s+1),
    'Accept-Ranges':'bytes'}});
}

/* دەنگ: یەکەم لە پاشەکەوتەکان (هەموو cacheـەکان، هی وەشانە کۆنەکانیش)، پاشان ئینتەرنێت */
async function audio(req,same){
  const hit=await caches.match(req.url,{ignoreVary:true});
  if(hit)return ranged(req,hit);
  if(same){                                   /* فایلی دەنگی وشە لەناو ئەپەکە: پاشەکەوت دەکرێت */
    try{const r=await fetch(req.url);if(r.ok){const c=await caches.open(SHELL_CACHE);c.put(req.url,r.clone());return ranged(req,r)}}catch(_){}
  }
  return fetch(req);
}

/* ئینتەرنێت یەکەم، ئەگەر نەبوو لە پاشەکەوت */
async function netFirst(req,name,timeout){
  const cache=await caches.open(name);
  const net=fetch(req).then(r=>{if(r&&(r.ok||r.type==='opaque'))cache.put(req,r.clone());return r});
  try{
    if(timeout){return await Promise.race([net,new Promise((_,rej)=>setTimeout(()=>rej(new Error('slow')),timeout))])}
    return await net;
  }catch(err){
    const m=await caches.match(req,{ignoreVary:true})||(req.mode==='navigate'?(await caches.match('index.html'))||(await caches.match('./')):null);
    if(m)return m;
    return net;
  }
}

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const u=new URL(req.url);
  if(isAudioHost(u.hostname))return e.respondWith(audio(req,false));
  if(API_HOSTS.includes(u.hostname))return e.respondWith(netFirst(req,API_CACHE,0));
  if(u.origin===location.origin){
    if(/\.(mp3|ogg|wav|m4a)$/i.test(u.pathname))return e.respondWith(audio(req,true));
    if(u.pathname.endsWith('sw.js'))return;
    return e.respondWith(netFirst(req,SHELL_CACHE,req.mode==='navigate'?4000:0));
  }
});
