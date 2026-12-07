self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Minimal pass-through fetch handler so browsers treat JellyWrap as an installable PWA
// without interfering with direct Jellyfin or OpenRouter API requests.
self.addEventListener("fetch", () => {});
