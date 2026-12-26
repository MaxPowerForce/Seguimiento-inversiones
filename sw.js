// La sesión privada requiere conexión. No almacenar respuestas autenticadas.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith("cartera-v")).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((clients) =>
    clients.length ? clients[0].focus() : self.clients.openWindow("./")));
});
