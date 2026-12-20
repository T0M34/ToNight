/* ToNight — service worker : installation PWA + cache de base.
   Déploiement Vercel/GitHub : copier ce fichier en /sw.js à la racine
   (à côté d'index.html) pour qu'il contrôle tout le site ; le code
   d'enregistrement dans index.html choisit alors automatiquement
   "sw.js" sur le domaine Vercel, et "assets/sw.js" ailleurs. */
var CACHE = "tonight-v1";
var SCOPE = self.registration.scope;
var BASE = /\/assets\/$/.test(SCOPE) ? SCOPE.replace(/assets\/$/, "") : SCOPE;
var CORE = [
  BASE,
  BASE + "index.html",
  BASE + "assets/manifest.webmanifest",
  BASE + "assets/icon-192.png",
  BASE + "assets/icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(CORE.map(function (url) {
        return cache.add(url).catch(function () { /* un fichier absent ne bloque pas l'installation */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) { return key !== CACHE; })
        .map(function (key) { return caches.delete(key); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return; /* affiches distantes : réseau direct */

  if (request.mode === "navigate") {
    /* Page : réseau d'abord (catalogue toujours à jour), cache en secours hors-ligne. */
    event.respondWith(
      fetch(request).then(function (response) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(BASE + "index.html", copy); });
        return response;
      }).catch(function () {
        return caches.match(BASE + "index.html").then(function (cached) {
          return cached || caches.match(BASE);
        });
      })
    );
    return;
  }

  /* Icônes, manifest et autres fichiers du site : cache d'abord, puis réseau. */
  event.respondWith(
    caches.match(request).then(function (cached) {
      return cached || fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      });
    })
  );
});
