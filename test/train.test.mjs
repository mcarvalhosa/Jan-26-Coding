// Tests for the training tab's data and recommendation logic.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Chess } from "../web/js/vendor/chess.js";
import { ENDGAMES, THEMES, recommend } from "../web/js/train.js";
import { buildPuzzlePrompt, sanitizePuzzle } from "../web/js/coach/prompt.js";

const uciObj = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
const emptyStore = () => ({ puzzle: { rating: 1000, done: [], themes: {} }, openings: {}, endgames: {} });

test("every puzzle is legal from start to finish", () => {
  const puzzles = JSON.parse(readFileSync(new URL("../web/data/puzzles.json", import.meta.url)));
  assert.ok(puzzles.length > 5000);
  for (const [id, fen, moves, rating] of puzzles) {
    const chess = new Chess(fen);
    for (const m of moves.split(" ")) assert.doesNotThrow(() => chess.move(uciObj(m)), `${id} ${m}`);
    assert.ok(rating >= 600 && rating < 2000);
  }
});

test("every opening tree move is legal and families have both colours", () => {
  const families = JSON.parse(readFileSync(new URL("../web/data/openings.json", import.meta.url)));
  assert.ok(families.some((f) => f.color === "w") && families.some((f) => f.color === "b"));
  const walk = (node, chess) => {
    for (const [uci, [san, child]] of Object.entries(node.c)) {
      const m = chess.move(uciObj(uci));
      assert.equal(m.san, san);
      walk(child, chess);
      chess.undo();
    }
  };
  for (const f of families) walk(f.tree, new Chess());
});

test("endgame positions are legal and not already over", () => {
  for (const eg of ENDGAMES) {
    const chess = new Chess(eg.fen);
    assert.ok(!chess.isGameOver(), eg.id);
    assert.ok(["w", "b"].includes(eg.user));
  }
});

test("recommend starts with hanging pieces when there is no history", () => {
  const rec = recommend(emptyStore(), []);
  assert.match(rec.headline, /Ainda não tenho partidas/);
  assert.equal(rec.items[0].theme, "hangingPiece");
  assert.ok(rec.items.length >= 2);
});

test("recommend follows the player's most common errors and phases", () => {
  const history = [
    { color: "b", errors: [{ kinds: ["ignored_threat"], phase: "middlegame" }, { kinds: ["ignored_threat"], phase: "opening" }] },
    { color: "b", errors: [{ kinds: ["ignored_threat", "better_move"], phase: "opening" }, { kinds: ["left_hanging"], phase: "endgame" }] },
  ];
  const rec = recommend(emptyStore(), history);
  assert.equal(rec.items[0].theme, "defensiveMove");
  assert.match(rec.headline, /ameaças/);
  const all = recommend(emptyStore(), history).items;
  assert.ok(all.every((i) => i.type !== "puzzles" || THEMES[i.theme]));
});

test("recommend reads the old history format", () => {
  const rec = recommend(emptyStore(), [{ kinds: ["allows_mate", "allows_mate"] }]);
  assert.equal(rec.items[0].theme, "mateIn1");
});

test("puzzle prompt keeps only whitelisted fields", () => {
  const payload = sanitizePuzzle({ fen: "8/8/8/8/8/8/8/K6k w - - 0 1", line: ["e4", "Cxe5"], themes: ["Garfo"], color: "b", extra: "x" });
  assert.deepEqual(Object.keys(payload).sort(), ["jogador_com_as", "lance_do_adversario_antes", "posicao_fen", "solucao_do_jogador", "temas"]);
  assert.equal(payload.jogador_com_as, "pretas");
  assert.match(buildPuzzlePrompt(payload), /Cxe5/);
  assert.equal(sanitizePuzzle({ fen: "x" }), null);
});
