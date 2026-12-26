// Replace the old offline worker so cached pages stop intercepting navigation.
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.registration.unregister());
});
