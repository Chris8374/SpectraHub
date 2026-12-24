/* Le SW du laboratoire SSTV ne contrôle que /HFtools/sstv/, jamais WEFAX. */
const CACHE='hftools-sstv-lab01-audio-v4-wefax';
const ASSETS=['./','./index.html','./style.css','./settings-mobile-v05f.css','./sstv-theme.css','./sstv-app.js','./sstv-core.js','./sstv-cma.js','./sstv-worklet.js','./app-shell.js','./radio-modes.js','./sstv-ui.js','./manifest.json','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('hftools-sstv-lab')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==self.location.origin||!u.pathname.startsWith(new URL('./',self.location.href).pathname))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{});}return r;}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
});
