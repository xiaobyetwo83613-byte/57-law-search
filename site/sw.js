// Service worker：網站本體快取優先，導覽請求離線回 index.html，/data/ 交給 data.js。
const VERSION = "v4";
const SHELL = "shell-" + VERSION;
const DATA = "law-data-v1";
const FILES = [
  "/", "/index.html", "/ink.css?v=3", "/app.css?v=3", "/app.js?v=3", "/search.js?v=3",
  "/data.js?v=3", "/store.js?v=3", "/flags.js?v=3", "/features.js?v=3", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)); }

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/data/")) return;

  if (req.mode === "navigate") {
    e.respondWith(
      Promise.race([fetch(req), timeout(3000)]).catch(() =>
        caches.match("/index.html").then((r) => r || caches.match("/")))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
      return res;
    }))
  );
});
