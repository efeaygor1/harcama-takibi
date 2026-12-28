/* İnternetsiz açılma. V ve DOSYALAR araclar/surum.js ile yazılır, elle değiştirme. */
const V='f26a779006';
const DOSYALAR=["index.html","kayit.js","manifest.webmanifest","simge/apple-180.png","simge/maske-512.png","simge/simge-192.png","simge/simge-512.png","simge/simge.svg","telefon.js","uygulama.js","yazi/lira.woff2","yazi/manrope-latin-ext.woff2","yazi/manrope-latin.woff2","yazi/newsreader-latin-ext.woff2","yazi/newsreader-latin.woff2"];
const ON='harcama-takibi-',AD=ON+V;
/* ?v: sunucunun ve tarayıcının eski kopyası yerine bu sürümün dosyaları gelsin */
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(AD);
  await Promise.all(DOSYALAR.map(async f=>{const r=await fetch(f+'?v='+V,{cache:'reload'});if(!r.ok)throw new Error(f+' '+r.status);await c.put(f,r.redirected?new Response(await r.blob(),{headers:{'Content-Type':r.headers.get('Content-Type')||''}}):r)}));
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith(ON)&&k!==AD)await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message',e=>{if(e.data==='gec')self.skipWaiting()});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url),kok=new URL('./',self.location).href;
  if(e.request.method!=='GET'||!u.href.startsWith(kok))return;
  e.respondWith((async()=>{
    const c=await caches.open(AD),yol=u.origin+u.pathname;
    return await c.match(e.request.mode==='navigate'&&(yol===kok||yol===kok+'index.html')?'index.html':yol)||fetch(e.request);
  })());
});
