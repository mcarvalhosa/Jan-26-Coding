// Prepares the app for offline use and tells the user when it is ready.
// See sw.js: the service worker stores the page itself; this stores the big
// files (engine and training data), listed by the build in offline.json.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function note(text, hideAfter) {
  let el = document.getElementById("offline-note");
  if (!el) {
    el = document.createElement("div");
    el.id = "offline-note";
    el.setAttribute("role", "status");
    el.addEventListener("click", () => { el.hidden = true; });
    document.body.append(el);
  }
  el.textContent = text;
  el.hidden = false;
  if (hideAfter) setTimeout(() => { el.hidden = true; }, hideAfter);
}

// Resolves when the page itself is stored; rejects if that install failed.
async function pageStored() {
  const registration = await navigator.serviceWorker.register("sw.js");
  if (registration.active) return;
  const worker = registration.installing || registration.waiting;
  await new Promise((resolve, reject) => {
    const check = () => {
      if (worker.state === "activated") resolve();
      else if (worker.state === "redundant") reject(new Error("service worker install failed"));
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

async function store(cache, path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(path);
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      await cache.put(path, response);
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await wait(1500 * attempt);
    }
  }
}

export async function prepareOffline() {
  let missing = null;
  try {
    await pageStored();
    const { cache: name, files } = await (await fetch("offline.json")).json();
    const cache = await caches.open(name);
    missing = [];
    for (const path of files) if (!(await cache.match(path))) missing.push(path);
    if (!missing.length) return;
    navigator.storage?.persist?.().catch(() => {});
    for (const [i, path] of missing.entries()) {
      note(`A guardar para usar sem internet… ${i + 1}/${missing.length}. Não feches a app.`);
      await store(cache, path);
    }
    note("✓ Pronto: já funciona sem internet.", 8000);
  } catch (err) {
    console.warn("Offline", err);
    // Offline with everything stored never gets here; offline or failing halfway does.
    note("Ainda não está pronto para usar sem internet. Volta a abrir a app com ligação.");
  }
}
