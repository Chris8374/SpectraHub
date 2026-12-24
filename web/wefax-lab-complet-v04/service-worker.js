/* HFtools WEFAX — service worker limité à /HFtools/wefax/ (enregistré avec scope './').
 * Cache propre à WEFAX : « hftools-wefax-… ». À l'activation, ne supprime que les anciens caches WEFAX
 * (hftools-wefax-* et les caches d'essai hftools-v06[a-f]-exp-*). Ne touche jamais aux caches de la SSTV,
 * de l'accueil ni de la V0.5g. Toute requête hors du périmètre /HFtools/wefax/ est ignorée (réseau normal). */
const CACHE='hftools-wefax-v07a-1';
const ASSETS=['./','./index.html','./style.css','./settings-mobile-v05f.css','./app.js','./fax-view.js','./app-shell.js','./screen-awake.js','./radio-modes.js','./exp-v06a.css','./wefax-core.js','./wefax-drift.js','./wefax-sync-safe.js','./wefax-calibration-p2.js','./wefax-probe.js','./wefax-diag.js','./wefax-worklet-exp.js','./wefax-cma.js','./wefax-repair.js','./wefax-tuning.js','./wefax-stations.js','./wefax-apt.js','./wefax-gallery.js','./tuning-v06e.css','./manifest.json','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE && (k.startsWith('hftools-wefax-') || /^hftools-v06[a-f]-exp-\d+$/.test(k))).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||!event.request.url.startsWith(self.registration.scope))return;
 if(event.request.mode==='navigate'){
  event.respondWith(fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put('./index.html',copy));}return response;}).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html'))));
  return;
 }
 // Code et styles : revalidation réseau avant le cache (évite les CSS périmés).
 if(['style','script','worker','manifest'].includes(event.request.destination)) {
  event.respondWith(fetch(event.request).then(response=>{
   if(response.ok){const clone=response.clone();caches.open(CACHE).then(c=>c.put(event.request,clone));}
   return response;
  }).catch(()=>caches.open(CACHE).then(c=>c.match(event.request,{ignoreSearch:true}))));
  return;
 }
 event.respondWith(caches.open(CACHE).then(c=>c.match(event.request,{ignoreSearch:true})).then(cached=>cached||fetch(event.request)));
});
