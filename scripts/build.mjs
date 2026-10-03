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

const files = listFiles(dist).filter((p) => !p.endsWith("sw.js")).sort();
const hash = createHash("sha256");
for (const file of files) hash.update(relative(dist, file)).update(readFileSync(file));
const version = hash.digest("hex").slice(0, 12);
const assets = ["./", ...files.map((f) => relative(dist, f)).filter((f) => !f.endsWith("COPYING.txt"))];

const swPath = join(dist, "sw.js");
writeFileSync(swPath, readFileSync(swPath, "utf8")
  .replace("__VERSION__", version)
  .replace("__ASSETS__", JSON.stringify(assets, null, 2)));

console.log(`dist/ pronto: ${files.length + 1} ficheiros, versão ${version}`);
