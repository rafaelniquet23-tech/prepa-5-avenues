/* Service worker : affiche chaque notification reçue, ouvre le service concerné, garde l'application hors ligne. */
const CACHE = "prepa-__VERSION__";
const FICHIERS = __FICHIERS__;

self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Application : réseau d'abord (mise à jour), copie locale si hors ligne. Les données Supabase ne sont jamais mises en cache ici.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const copie = r.clone(); if (r.ok) caches.open(CACHE).then((c) => c.put(e.request, copie)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("./index.html"))));
});

// Chaque push reçu affiche une notification visible (exigé par iOS et Chrome)
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { titre: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titre || "Prépa 5 Avenues", {
    body: d.corps || "", icon: "icones/icone-192.png", badge: "icones/badge-96.png", data: { url: d.url || "./" }, timestamp: Date.now(),
  }));
});

// Toucher une notification ouvre le service concerné
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const cible = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if (c.url.startsWith(self.registration.scope)) return c.navigate(cible).then((x) => (x || c).focus());
    return self.clients.openWindow(cible);
  }));
});
