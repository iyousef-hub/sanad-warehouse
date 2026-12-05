// مستودع سند: يشتغل بدون إنترنت بعد أول فتح
const C = "sanad-v2";
const SHELL = ["./", "index.html", "app.js", "local.js", "catalog.json", "manifest.webmanifest", "img/logo-512.png", "img/icon-256.png", "img/qaf.webp", "img/kenzo.webp", "img/apple-touch-icon.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.hostname === "api.anthropic.com") return;
  if (u.origin === location.origin) {
    // network first for our files so updates arrive, cache as fallback
    e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
  } else {
    e.respondWith(caches.match(e.request).then((m) => m || fetch(e.request).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); } return r; })));
  }
});
