// Service worker: makes the app open and work offline.
//
// Installing only stores the small files (CORE), so the page opens offline
// even if the first visit is cut short. The big ones (the 7 MB engine and the
// training data) go to HEAVY_CACHE one by one, from js/offline.js, which
// retries and shows the progress. That cache is named after its contents, so
// app updates don't download the engine again. The build fills in the
// placeholders.
const CACHE = "xadrez-d9953930a989";
const HEAVY_CACHE = "xadrez-motor-055bc7f9ce69";
const CORE = [
  "./",
  "css/app.css",
  "css/pieces.css",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon.svg",
  "index.html",
  "js/backup.js",
  "js/board.js",
  "js/coach/prompt.js",
  "js/coach/review.js",
  "js/coach/tactics.js",
  "js/engine.js",
  "js/main.js",
  "js/offline.js",
  "js/train.js",
  "js/vendor/chess.js",
  "manifest.webmanifest",
  "offline.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE.map((path) => new Request(path, { cache: "no-cache" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith("xadrez-") && k !== CACHE && k !== HEAVY_CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function respond(request) {
  const hit = await caches.match(request, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(request);
  } catch (err) {
    const page = request.mode === "navigate" && await caches.match(new URL("./", self.registration.scope).href);
    if (page) return page;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // The coach API always goes to the network.
  if (event.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith(respond(event.request));
});
