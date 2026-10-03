// Tests for the deterministic tactical detectors. Each uses a small,
// hand-checked position so a failure points at one piece of chess logic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "../web/js/vendor/chess.js";
import * as tactics from "../web/js/coach/tactics.js";

const board = (fen) => new Chess(fen, { skipValidation: true });
const enPrise = (fen, color) => Object.fromEntries(tactics.piecesEnPrise(board(fen), color).map((e) => [e.square, e.loss]));

test("undefended knight attacked by a pawn is en prise", () => {
  const found = enPrise("rnbqkb1r/ppp2ppp/3p1n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4", "w");
  assert.equal(found.e5, 3);
  assert.equal(found.e4, 1);
});

test("defended piece attacked by an equal piece is safe", () => {
  assert.deepEqual(enPrise("4k3/8/8/1n6/3N4/4P3/8/4K3 w - - 0 1", "w"), {});
});

test("piece attacked by a cheaper piece is en prise even if defended", () => {
  assert.equal(enPrise("4k3/8/8/4p3/3R4/2P5/8/4K3 w - - 0 1", "w").d4, 4);
});

test("queen taking a defended pawn loses material", () => {
  const b = board("4k3/8/3p4/4p3/8/8/4Q3/4K3 w - - 0 1");
  const move = b.moves({ verbose: true }).find((m) => m.lan === "e2e5");
  assert.equal(tactics.seeCapture(b, move), 1 - 9);
});

test("pinned piece is detected and counted as en prise", () => {
  const fen = "4k3/8/2n5/1B1P4/8/8/8/4K3 b - - 0 1";
  assert.equal(enPrise(fen, "b").c6, 3);
  assert.deepEqual(tactics.absolutePins(board(fen), "b"), [["c6", "b5"]]);
});

test("knight fork of king and rook", () => {
  const forks = Object.fromEntries(tactics.forksAvailable(board("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1")).map((f) => [f.move.lan, f.targets]));
  assert.deepEqual(forks.b5c7, ["a8", "e8"]);
});

test("fork onto a defended square is not a fork", () => {
  const forks = tactics.forksAvailable(board("r2qk3/8/8/1N6/8/8/8/4K3 w - - 0 1")).map((f) => f.move.lan);
  assert.ok(!forks.includes("b5c7"));
});

test("scholar's mate threat", () => {
  const b = board("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3");
  assert.deepEqual(tactics.mateThreats(b, "b").map((m) => m.lan), ["h5f7"]);
});

test("back-rank mate in one", () => {
  assert.deepEqual(tactics.matesInOne(board("6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1")).map((m) => m.lan), ["e1e8"]);
});

test("winning capture of a hanging piece", () => {
  const captures = tactics.winningCaptures(board("4k3/8/8/3b4/8/8/8/3RK3 w - - 0 1")).map((c) => [c.move.lan, c.gain]);
  assert.deepEqual(captures, [["d1d5", 3]]);
});

test("position insights: three levels, Portuguese text, no duplicate", () => {
  const insights = tactics.positionInsights("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3");
  const mate = insights.dangers[0];
  assert.equal(mate.kind, "mate_threat");
  assert.equal(mate.solution, "O adversário ameaça mate com Dxf7#.");
  assert.deepEqual(mate.arrows, [["h5", "f7"]]);
  assert.ok(mate.nudge && mate.hint);
  assert.ok(insights.dangers.every((d) => d.kind !== "hanging"));
});

test("insights for a fork position", () => {
  const insights = tactics.positionInsights("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1");
  const fork = insights.chances.find((c) => c.kind === "fork");
  assert.equal(fork.solution, "Cc7+ faz um garfo: ataca a torre adversária em a8, o rei adversário em e8.");
});

test("SAN translated to Portuguese", () => {
  assert.equal(tactics.sanPt("Nxe5+"), "Cxe5+");
  assert.equal(tactics.sanPt("Qd8#"), "Dd8#");
  assert.equal(tactics.sanPt("Rfe1"), "Tfe1");
  assert.equal(tactics.sanPt("Kg1"), "Rg1");
  assert.equal(tactics.sanPt("e8=Q"), "e8=D");
  assert.equal(tactics.sanPt("O-O"), "O-O");
});
