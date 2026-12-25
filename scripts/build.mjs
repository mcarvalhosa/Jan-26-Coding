// Builds dist/: the web app plus the Stockfish WebAssembly files from the
// `stockfish` npm package, and a service worker that precaches everything.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dist = join(root, "dist");
const engineSrc = join(root, "node_modules", "stockfish");

rmSync(dist, { recursive: true, force: true });
cpSync(join(root, "web"), dist, { recursive: true });

mkdirSync(join(dist, "engine"));
for (const name of ["stockfish-18-lite-single.js", "stockfish-18-lite-single.wasm"]) {
  cpSync(join(engineSrc, "bin", name), join(dist, "engine", name));
}
// Stockfish is GPLv3: ship its licence next to it.
cpSync(join(engineSrc, "Copying.txt"), join(dist, "engine", "COPYING.txt"));

function listFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

const files = listFiles(dist).map((p) => relative(dist, p))
  .filter((f) => f !== "sw.js" && !f.endsWith("COPYING.txt")).sort();
const isHeavy = (f) => f.startsWith("engine/") || f.startsWith("data/");
const heavy = files.filter(isHeavy);
const core = files.filter((f) => !isHeavy(f));

function hashOf(list) {
  const hash = createHash("sha256");
  for (const file of list) hash.update(file).update(readFileSync(join(dist, file)));
  return hash.digest("hex").slice(0, 12);
}
const heavyVersion = hashOf(heavy);
// The big files, stored for offline use by js/offline.js.
writeFileSync(join(dist, "offline.json"), JSON.stringify({ cache: `xadrez-motor-${heavyVersion}`, files: heavy }));

const swPath = join(dist, "sw.js");
const sw = readFileSync(swPath, "utf8");
const version = createHash("sha256").update(hashOf(core)).update(heavyVersion).update(sw).digest("hex").slice(0, 12);
writeFileSync(swPath, sw
  .replace("__VERSION__", version)
  .replace("__HEAVY_VERSION__", heavyVersion)
  .replace("__CORE__", JSON.stringify(["./", ...core, "offline.json"], null, 2)));

console.log(`dist/ pronto: ${files.length + 3} ficheiros, versão ${version}`);
