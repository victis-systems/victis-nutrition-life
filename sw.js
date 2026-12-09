const CACHE = "victis-nutrition-life-20261208_dg2";
const SHELL = ["./", "index.html", "foods.json", "manifest.json", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "jszip.min.js", "xlsx.full.min.js", "victis-report-bug.js", "victis-delete-guard.js", "fonts/Inter-Regular.woff2", "fonts/Inter-Medium.woff2", "fonts/Inter-SemiBold.woff2", "fonts/Inter-Bold.woff2", "webvoice.js", "voice-entry.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => {})))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("victis-nutrition-life-") && k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isPage = req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
  if (isPage) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put("index.html", copy));
        }
        return res;
      }).catch(() =>
        caches.match("index.html").then((hit) => hit || caches.match("./"))
      )
    );
    return;
  }

  // The bundled Inter font files (fonts/), kept under their full address.
  if (/\/fonts\/Inter-[A-Za-z]+\.woff2$/.test(url.pathname)) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
    return;
  }

  const name = url.pathname.split("/").pop();
  if (!SHELL.includes(name) || name === "index.html") return;
  event.respondWith(
    caches.match(name).then((hit) => hit || fetch(req))
  );
});
