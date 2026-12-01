const CACHE = "baba-shoes-viewer-v3";
const CORE = ["./", "./index.html", "./manifest.json"];
const OPTIONAL = ["./pwa1.jpg", "./pwa2.jpg"];
const SHARED_PATH = "__shared_backup__.bsv";

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    await Promise.all(OPTIONAL.map(async path => {
      try { const response = await fetch(path); if (response.ok) await cache.put(path, response); } catch (_) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Android's installed-PWA Share Target posts the selected .bsv file here.
  if (request.method === "POST" && url.pathname.endsWith("/share/")) {
    event.respondWith((async () => {
      try {
        const form = await request.formData();
        const candidates = form.getAll("files");
        const file = candidates.find(item => item && typeof item.name === "string");
        if (!file) return new Response("No backup file was shared. Please choose a .bsv file.", {status:400});
        if (!file.name.toLowerCase().endsWith(".bsv") || file.size > 30 * 1024 * 1024) {
          return new Response("Please share a .bsv backup smaller than 30 MB.", {status:400});
        }
        const safeName = file.name.replace(/[\\r\\n"]/g, "_");
        const key = new Request(new URL(SHARED_PATH, self.registration.scope).href);
        const cache = await caches.open(CACHE);
        await cache.put(key, new Response(file, {
          headers: {
            "Content-Type": "application/octet-stream",
            "X-Backup-Filename": safeName
          }
        }));
        return Response.redirect(new URL("./?shared=1", self.registration.scope).href, 303);
      } catch (error) {
        return new Response("Could not receive this shared backup. Open Viewer and choose the file manually.", {status:500});
      }
    })());
    return;
  }

  // The page reads the one-time shared file, then this route removes it from cache.
  if (request.method === "GET" && url.pathname.endsWith("/" + SHARED_PATH)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const key = new Request(new URL(SHARED_PATH, self.registration.scope).href);
      const saved = await cache.match(key);
      if (!saved) return new Response("No shared backup is waiting.", {status:404});
      await cache.delete(key);
      return saved;
    })());
    return;
  }

  if (request.method !== "GET") return;
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok && (request.mode === "navigate" || CORE.concat(OPTIONAL).some(path => url.pathname.endsWith(path.replace("./", "/"))))) {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(() => caches.match("./index.html"))));
});
