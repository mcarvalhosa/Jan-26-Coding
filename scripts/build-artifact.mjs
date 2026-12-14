// Builds artifact/: the same app packaged as a claude.ai Artifact page.
// There the AI coach runs on the viewer's own Claude plan through the
// artifact `sample` capability, so no API key or server is needed.
// Run `npm run build` first; this reuses dist/.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dist = join(root, "dist");
const out = join(root, "artifact");
if (!existsSync(dist)) throw new Error("Corre primeiro `npm run build`.");

rmSync(out, { recursive: true, force: true });
cpSync(dist, out, { recursive: true });
// No service worker, manifest or home-screen icons inside claude.ai.
for (const name of ["sw.js", "manifest.webmanifest", "icons"]) rmSync(join(out, name), { recursive: true, force: true });

// The Artifact tool wraps the page in its own document skeleton, so the page
// is only the title, search metadata, stylesheets and the body's content.
const html = readFileSync(join(root, "web", "index.html"), "utf8");
const body = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>")).trim()
  .replace('<header class="topbar">', '<claude-header class="topbar">')
  .replace("</header>", "</claude-header>");
const search = "Um treinador de xadrez onde jogas contra o Stockfish e recebes avisos antes de pendurar peças, " +
  "pistas, simulações de lances e uma revisão dos teus erros no fim de cada partida. " +
  "Tabuleiro com barra de avaliação, linhas do motor e explicações do treinador em português. " +
  "Tem também um separador de treino com puzzles por tema, aberturas e finais, e um plano recomendado. " +
  "Parecido com a análise do Lichess ou do Chess.com, mas a ensinar enquanto jogas.";
writeFileSync(join(out, "index.html"), `<title>Treinador de Xadrez</title>
<meta name="claude:search" content="${search}">
<link rel="stylesheet" href="css/pieces.css">
<link rel="stylesheet" href="css/app.css">
${body}
`);
console.log("artifact/ pronto");
