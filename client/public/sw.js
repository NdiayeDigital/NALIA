/* Service Worker NALIA — notifications Web Push & cache sélectif hors-ligne */
const CACHE_NAME = "nalia-shell-v1";
const SHELL_ASSETS = [
  "/manifest.webmanifest",
  "/brand/nalia-app-icon.png",
  "/brand/nalia-wordmark.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function isSafeRelativeUrl(url) {
  if (typeof url !== "string" || !url) return false;
  try {
    const resolved = new URL(url, self.location.origin);
    return resolved.origin === self.location.origin;
  } catch {
    return false;
  }
}

self.addEventListener("push", (event) => {
  let payload = {
    title: "NALIA",
    body: "Vous avez une nouvelle notification.",
    url: "/",
    tag: "nalia-notification",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: typeof parsed.title === "string" && parsed.title ? parsed.title : payload.title,
        body: typeof parsed.body === "string" ? parsed.body : payload.body,
        url: isSafeRelativeUrl(parsed.url) ? parsed.url : "/",
        tag: typeof parsed.tag === "string" && parsed.tag ? parsed.tag : payload.tag,
      };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/brand/nalia-app-icon.png",
      badge: "/brand/nalia-app-icon.png",
      tag: payload.tag,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url;
  const targetUrl = isSafeRelativeUrl(rawUrl) ? new URL(rawUrl, self.location.origin).href : `${self.location.origin}/`;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          client.navigate(targetUrl).catch(() => undefined);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Ne jamais mettre en cache les API, les données privées, les tickets ni l'administration.
  const pathname = url.pathname;
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/ticket/") ||
    pathname.startsWith("/gestion") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/__manus__/")
  ) {
    return;
  }

  // Ressources statiques publiques (brand, gallery, assets Vite hashés) : cache-first.
  if (
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/brand/") ||
    pathname.startsWith("/gallery/") ||
    pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        });
      }),
    );
  }
});
