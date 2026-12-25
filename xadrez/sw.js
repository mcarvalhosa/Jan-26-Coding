// Service worker: caches the whole app (including the 7 MB engine) so it
// opens instantly and works offline. The build replaces the two
// placeholders below with a content hash and the list of files.
const VERSION = "039f1eacc8cc";
const ASSETS = [
  "./",
  "css/app.css",
  "css/pieces.css",
  "data/openings.json",
  "data/puzzles.json",
  "engine/stockfish-18-lite-single.js",
  "engine/stockfish-18-lite-single.wasm",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon.svg",
  "index.html",
  "js/board.js",
  "js/coach/prompt.js",
  "js/coach/review.js",
  "js/coach/tactics.js",
  "js/engine.js",
  "js/main.js",
  "js/train.js",
  "js/vendor/chess.js",
  "manifest.webmanifest"
];
const CACHE = `xadrez-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("xadrez-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // The coach API always goes to the network.
  if (event.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || fetch(event.request)),
  );
});
