/* RADIO SDR V0.5f — app-shell cache only, no SDR protocol handling. */
'use strict';
const ROOT = new URL(self.registration.scope);
const PREFIX = 'f5pgp-radio-sdr:' + ROOT.href + ':';
const CACHE = PREFIX + 'v05m-2';
const validScope = ROOT.origin === self.location.origin && ROOT.pathname !== '/';
const core = ['index.html', 'radio-sdr.webmanifest', 'radio-sdr-pwa-192.png', 'radio-sdr-pwa-512.png'];
const optional = ['servers.json', 'frequencies.json', 'icon-192.png', 'F5PGP_Radio_SDR_memoires_editables.csv',
  'nr-live-v01/worker.js', 'nr-live-v01/wdsp.js', 'nr-live-v01/wdsp.wasm',
  'nr-lab-cw-v01/worker-live.js', 'nr-lab-cw-v01/wdsp-cw-standard.js', 'nr-lab-cw-v01/wdsp-cw-standard.wasm',
  'hftools-lab-v04/index.html', 'wefax-lab-complet-v04/index.html?source=f5pgp',
  ...['navtex','sstv','ft8'].map(m=>'hftools-lab-v04/'+m+'/index.html?source=f5pgp')];
const rootNames = new Set([...core, 'servers.json', 'frequencies.json', 'icon-192.png', 'F5PGP_Radio_SDR_memoires_editables.csv']);
const moduleDirs = ['nr-live-v01/', 'nr-lab-cw-v01/', 'hftools-lab-v04/', 'wefax-lab-complet-v04/'];
const assetExtension = /\.(?:html?|js|mjs|css|wasm|json|csv|png|jpe?g|webp|svg|ico|woff2?|ttf|webmanifest|bin|onnx|txt|data|tflite)$/i;
function allowed(url) {
  if (!validScope || url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return false;
  const rel = url.pathname.slice(ROOT.pathname.length);
  return rel === '' || rootNames.has(rel) || (moduleDirs.some(dir=>rel.startsWith(dir)) && assetExtension.test(rel));
}
function cacheable(response, url) {
  if (!response.ok || response.status !== 200 || response.redirected || !response.url || !allowed(new URL(response.url))) return false;
  const cc = response.headers.get('Cache-Control') || '';
  if (/\b(?:no-store|private)\b/i.test(cc) || response.headers.get('Vary') === '*') return false;
  const ct = response.headers.get('Content-Type') || '';
  const html = url.pathname.endsWith('/') || /\.html?$/i.test(url.pathname);
  if (html) return /text\/html|application\/xhtml\+xml/i.test(ct);
  if (/text\/html|application\/xhtml\+xml/i.test(ct)) return false;
  if (/\.wasm$/i.test(url.pathname)) return /application\/(?:wasm|octet-stream)/i.test(ct);
  if (/\.(?:js|mjs)$/i.test(url.pathname)) return /javascript|ecmascript/i.test(ct);
  return true;
}
function keyFor(url) {
  // Only the known decoder parameter is accepted. No arbitrary query data in cache.
  const k = new URL(url.href);
  if (k.pathname === ROOT.pathname) k.pathname += 'index.html';
  if (!(moduleDirs.slice(2).some(dir=>k.pathname.startsWith(ROOT.pathname+dir)) && k.search === '?source=f5pgp')) k.search = '';
  k.hash = '';
  return k.href;
}
async function warm(cache, relative) {
  const url = new URL(relative, ROOT);
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), 12000);
  try {
    const response = await fetch(url.href, {cache:'reload', credentials:'same-origin', redirect:'error', signal:controller.signal});
    if (!cacheable(response, url)) throw new Error('Uncacheable: '+relative);
    await cache.put(keyFor(url), response);
  } finally {clearTimeout(timer);}
}
self.addEventListener('install', event=>{
  event.waitUntil((async()=>{
    if (!validScope) throw new Error('RADIO SDR must use a dedicated directory.');
    const cache = await caches.open(CACHE);
    // All four app-shell resources are mandatory; optional modules must not block installation.
    await Promise.all(core.map(path=>warm(cache,path)));
    // Sequential prefetch avoids a burst of simultaneous requests to the web host.
    for (const path of optional) {try {await warm(cache,path);} catch (_) { /* runtime fallback if later available */ }}
  })());
});
self.addEventListener('activate', event=>{
  event.waitUntil((async()=>{
    if (!validScope) return;
    for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    // Deliberately no skipWaiting, no clients.claim and no navigation/reload.
  })());
});
self.addEventListener('fetch', event=>{
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || !allowed(url) || request.headers.has('Range') || request.headers.has('Authorization')) return;
  if (url.search && url.search !== '?source=f5pgp' && request.mode !== 'navigate') return;
  // Do not handle live SDR traffic, unrelated URLs, cross-origin traffic or non-GET requests.
  // Network-first: the site's current files always win over an existing cache.
  event.respondWith((async()=>{
    const key = keyFor(url);
    let cache;
    try {cache = await caches.open(CACHE);} catch (_) {}
    try {
      const response = await fetch(request,{cache:'no-cache'});
      if (response.status < 500) {
        if (cache && cacheable(response,url) && (!url.search || url.search === '?source=f5pgp')) {
          try {await cache.put(key,response.clone());} catch (_) {}
        }
        return response;
      }
      if (cache) {const saved = await cache.match(key); if (saved) return saved;}
      return response;
    } catch (error) {
      if (cache) {const saved = await cache.match(key); if (saved) return saved;}
      if (request.mode === 'navigate') return new Response('RADIO SDR: this page is not cached yet. Reconnect to the network.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
      return Response.error();
    }
  })());
});
