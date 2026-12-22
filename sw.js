// Offline copy of the app. build.mjs fills in version and files.
const CACHE = "wochentopf-bf063c0064", FILES = ["./","manifest.webmanifest","icons/icon.svg","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","fonts/bricolage.woff2","fonts/figtree.woff2","fonts/plexmono-400.woff2","fonts/plexmono-600.woff2"];
const PATIENCE = 2500; // ms to wait for a weak connection before the saved copy is shown

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function newestFirst(event, key) {
  const cache = await caches.open(CACHE), saved = await cache.match(key);
  const online = fetch(event.request, { cache: "no-cache" }).then(res => { if (res.ok) cache.put(key, res.clone()); return res; });
  event.waitUntil(online.catch(() => {}));
  if (!saved) return online;
  return Promise.race([online.then(res => res.ok ? res : saved), new Promise(r => setTimeout(r, PATIENCE, saved))]).catch(() => saved);
}
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url), path = url.href.slice(self.registration.scope.length).replace(/[?#].*/, "");
  if (e.request.method !== "GET" || !url.href.startsWith(self.registration.scope)) return;
  if (path === "" || path === "index.html") e.respondWith(newestFirst(e, "./"));
  else if (path === "prices/prices.json") e.respondWith(newestFirst(e, path));
  else if (FILES.includes(path)) e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
