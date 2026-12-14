var CACHE = 'runway-v9';
var ASSETS = ['./', './index.html', './manifest.json', './icon.png', './styles/look.css', './styles/look-parts.css',
  './fonts/figtree-latin.woff2', './lib/agent-entries.js', './lib/agent-crypto.js', './lib/agent-sync.js', './lib/agent-view.js',
  './lib/move-rules.js', './lib/move-view.js'];

self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(ASSETS); }));
  self.skipWaiting();
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.filter(function(k){ return /^runway-/.test(k) && k !== CACHE; }).map(function(k){ return caches.delete(k); }));
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function(e){
  if(e.request.method !== 'GET') return;
  // Only the app's own files: GitHub (the crew's entries) is never cached here.
  if(new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then(function(res){
      var copy = res.clone();
      caches.open(CACHE).then(function(c){ c.put(e.request, copy); });
      return res;
    }).catch(function(){
      return caches.match(e.request);
    })
  );
});
