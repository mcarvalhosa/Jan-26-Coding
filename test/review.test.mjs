// Tests for move classification and explanation facts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewMove, winPercent } from "../web/js/coach/review.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

test("win percent is symmetric and bounded", () => {
  assert.equal(winPercent({ cp: 0 }), 50);
  assert.ok(Math.abs(winPercent({ cp: 300 }) + winPercent({ cp: -300 }) - 100) < 1e-9);
  assert.equal(winPercent({ mate: 3 }), 100);
  assert.equal(winPercent({ mate: -1 }), 0);
});

test("hanging the queen is a blunder with an explanation", () => {
  // 1.e4 d6 2.Qg4?? and the c8 bishop takes the queen.
  const review = reviewMove({
    fen: "rnbqkbnr/ppp1pppp/3p4/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    move: "d1g4", evalBefore: { cp: 30 }, evalAfter: { cp: -850 },
    bestMove: "g1f3", bestPv: ["g1f3", "b8c6"], replyPv: ["c8g4"],
  });
  assert.equal(review.classification, "blunder");
  assert.equal(review.move_san, "Dg4");
  assert.equal(review.facts[0].kind, "moved_piece_hangs");
  assert.equal(review.facts[0].text, "A tua dama em g4 fica pendurada: o adversário joga Bxg4 e ganha 9 pontos de material.");
  assert.equal(review.best_move_san, "Cf3");
  assert.deepEqual(review.best_line_san, ["Cf3", "Cc6"]);
  assert.deepEqual(review.reply_line_san, ["Bxg4"]);
});

test("playing the engine move is best", () => {
  const review = reviewMove({ fen: START, move: "e2e4", evalBefore: { cp: 30 }, evalAfter: { cp: 25 }, bestMove: "e2e4" });
  assert.equal(review.classification, "best");
  assert.equal(review.win_drop, 0);
});

test("allowing mate is reported first", () => {
  // Fool's mate: 1.f3 e5 2.g4?? Qh4#.
  const review = reviewMove({
    fen: "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2",
    move: "g2g4", evalBefore: { cp: -50 }, evalAfter: { mate: -1 }, bestMove: "e2e4",
  });
  assert.equal(review.classification, "blunder");
  assert.equal(review.facts[0].kind, "allows_mate");
  assert.match(review.facts[0].text, /Dh4#/);
});

test("delivering mate is scored as a win", () => {
  const review = reviewMove({ fen: "6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1", move: "e1e8", evalBefore: { mate: 1 }, evalAfter: { cp: 0 }, bestMove: "e1e8" });
  assert.equal(review.classification, "best");
  assert.equal(review.win_after, 100);
});

test("leaving another piece undefended is reported", () => {
  // The knight on c3 defends the bishop on e4 against the rook on e8; Nb5 abandons it.
  const review = reviewMove({
    fen: "4r1k1/8/8/8/4B3/2N5/8/6K1 w - - 0 1",
    move: "c3b5", evalBefore: { cp: 300 }, evalAfter: { cp: 0 }, bestMove: "e4d3",
  });
  const left = review.facts.find((f) => f.kind === "left_hanging");
  assert.ok(left, JSON.stringify(review.facts));
  assert.match(left.text, /o teu bispo em e4 sem proteção/);
});

test("illegal move throws", () => {
  assert.throws(() => reviewMove({ fen: START, move: "e2e5", evalBefore: { cp: 0 }, evalAfter: { cp: 0 } }), /Lance ilegal/);
});
