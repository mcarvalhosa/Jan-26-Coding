// Builds web/data/openings.json: opening trees for the training tab, from the
// lichess-org/chess-openings TSV files (CC0) kept in scripts/data-src/.
// Each family is a tree of book moves; the trainer accepts any book move on
// the player's turn and picks a book reply for the opponent.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Chess } from "../web/js/vendor/chess.js";

const root = new URL("..", import.meta.url).pathname;
const MAX_PLIES = 14;

export const FAMILIES = [
  { id: "italian", name: "Italiana", color: "w", match: (n) => n.startsWith("Italian Game") },
  { id: "ruy", name: "Espanhola (Ruy López)", color: "w", match: (n) => n.startsWith("Ruy Lopez") },
  { id: "scotch", name: "Escocesa", color: "w", match: (n) => n.startsWith("Scotch Game") },
  { id: "vienna", name: "Vienense", color: "w", match: (n) => n.startsWith("Vienna Game") },
  { id: "qg", name: "Gambito da Dama", color: "w", match: (n) => n.startsWith("Queen's Gambit") },
  { id: "london", name: "Sistema de Londres", color: "w", match: (n) => n.includes("London System") },
  { id: "sicilian", name: "Siciliana", color: "b", match: (n) => n.startsWith("Sicilian Defense") },
  { id: "french", name: "Francesa", color: "b", match: (n) => n.startsWith("French Defense") },
  { id: "caro", name: "Caro-Kann", color: "b", match: (n) => n.startsWith("Caro-Kann Defense") },
  { id: "scandi", name: "Escandinava", color: "b", match: (n) => n.startsWith("Scandinavian Defense") },
  { id: "qgd", name: "Gambito da Dama Recusado", color: "b", match: (n) => n.startsWith("Queen's Gambit Declined") },
  { id: "slav", name: "Eslava", color: "b", match: (n) => n.startsWith("Slav Defense") },
  { id: "kid", name: "Índia do Rei", color: "b", match: (n) => n.startsWith("King's Indian Defense") },
];

const rows = "abcde".split("").flatMap((f) => readFileSync(join(root, "scripts", "data-src", `${f}.tsv`), "utf8")
  .trim().split("\n").slice(1).map((line) => { const [eco, name, pgn] = line.split("\t"); return { eco, name, pgn }; }));

function toUci(pgn) {
  const chess = new Chess();
  const out = [];
  for (const token of pgn.split(/\s+/)) {
    if (!token || /^\d+\.+$/.test(token)) continue;
    const m = chess.move(token);
    out.push({ uci: m.from + m.to + (m.promotion || ""), san: m.san });
  }
  return out;
}

// Node: { n: name?, c: { uci: [san, node] } }
const result = [];
for (const family of FAMILIES) {
  const tree = { c: {} };
  let lines = 0;
  for (const row of rows.filter((r) => family.match(r.name))) {
    const moves = toUci(row.pgn);
    if (moves.length > MAX_PLIES) continue;
    let node = tree;
    for (const { uci, san } of moves) {
      node.c[uci] ??= [san, { c: {} }];
      node = node.c[uci][1];
    }
    // Keep the most specific name (the shortest line names the node first).
    node.n ??= row.name;
    lines++;
  }
  result.push({ id: family.id, name: family.name, color: family.color, lines, tree });
}
writeFileSync(join(root, "web", "data", "openings.json"), JSON.stringify(result));
console.log(result.map((f) => `${f.id}: ${f.lines}`).join(", "));
