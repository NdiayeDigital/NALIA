const CACHE = "nalia-v11";
const APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/pwa-maskable-512x512.png",
  "/apple-touch-icon.png",
  "/brand/nalia-wordmark.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function isNavigationRequest(request) {
  return request.mode === "navigate" || (request.headers.get("accept") || "").includes("text/html");
}

function isSafeRelativeUrl(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") && !url.includes("\\");
}

async function networkFirst(request, fallbackUrl, isApi = false) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (!isApi && response && response.ok && request.method === "GET") {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    if (!isApi) {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (fallbackUrl) {
        const fallback = await cache.match(fallbackUrl);
        if (fallback) return fallback;
      }
    }
    if (isApi) {
      return new Response(
        JSON.stringify({ error: "Hors connexion. Vérifiez votre réseau et réessayez." }),
        {
          status: 503,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        },
      );
    }
    return new Response("Hors connexion. Vérifiez votre réseau et réessayez.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok && request.method === "GET") {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);

  if (cached) return cached;
  const response = await networkPromise;
  if (response) return response;
  return new Response("", { status: 504 });
}

function displayNaliaNotification(payload) {
  const title = (payload && typeof payload.title === "string" && payload.title.trim()) || "NALIA";
  const body = (payload && typeof payload.body === "string" && payload.body.trim()) || "Nouvelle notification NALIA.";
  const url = payload && isSafeRelativeUrl(payload.url) ? payload.url : "/";
  const tag = (payload && typeof payload.tag === "string" && payload.tag) || `nalia-${Date.now()}`;

  return self.registration.showNotification(title, {
    body,
    icon: "/pwa-192x192.png",
    badge: "/pwa-192x192.png",
    vibrate: [200, 100, 200],
    tag,
    renotify: true,
    data: { url },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache API calls, SSE streams, or Vite dev source modules
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/@vite/") ||
    url.pathname.startsWith("/@fs/") ||
    url.pathname.startsWith("/@id/") ||
    url.pathname.startsWith("/node_modules/")
  ) {
    return;
  }

  if (isNavigationRequest(request)) {
    event.respondWith(networkFirst(request, "/index.html"));
    return;
  }

  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/brand/") ||
    url.pathname.startsWith("/gallery/") ||
    url.pathname.startsWith("/editorial/") ||
    /\.(?:png|jpg|jpeg|webp|svg|woff2?)$/i.test(url.pathname) ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  event.respondWith(networkFirst(request));
});

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { title: "NALIA", body: event.data.text() };
    }
  }
  event.waitUntil(displayNaliaNotification(payload));
});

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "SHOW_NOTIFICATION" && msg.payload) {
    event.waitUntil(displayNaliaNotification(msg.payload));
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || "/";
  const safePath = isSafeRelativeUrl(rawUrl) ? rawUrl : "/";
  const target = new URL(safePath, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if ("focus" in client && "navigate" in client) {
          return client.navigate(target).then((c) => (c && c.focus ? c.focus() : c)).catch(() => client.focus());
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
