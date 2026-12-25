import test from "node:test";
import assert from "node:assert/strict";
import { mergeData, parseBackup } from "../web/js/backup.js";

const old = {
  history: [{ date: 1, moves: 20 }, { date: 2, moves: 30 }],
  mistakes: [{ id: "f|a", fen: "f", played: "a", date: 1 }],
  training: {
    puzzle: { rating: 1400, done: ["p1", "p2"], themes: { fork: { ok: 5, n: 8 } }, review: { p2: { due: 9, step: 0 } }, ratings: [[1, 1010], [2, 1400]] },
    openings: { x: { runs: 3, clean: 1, errors: { a: 2 } } }, endgames: { kq: { tries: 2, wins: 1 } },
    mistakes: { "f|a": { due: 5, step: -1 } }, daily: { last: "2026-12-9", streak: 4 },
  },
  explanations: { k: "texto" },
};
const fresh = {
  history: [{ date: 3, moves: 10 }], mistakes: [{ id: "g|b", fen: "g", played: "b", date: 3 }],
  training: { puzzle: { rating: 990, done: ["p3"], themes: { fork: { ok: 1, n: 1 } }, review: {}, ratings: [[3, 990]] }, openings: {}, endgames: {}, mistakes: {}, daily: { last: "2026-12-25", streak: 1 } },
  explanations: null,
};

test("importing joins both sides", () => {
  const m = mergeData(fresh, old);
  assert.deepEqual(m.history.map((g) => g.date), [1, 2, 3]);
  assert.deepEqual(m.mistakes.map((x) => x.id), ["f|a", "g|b"]);
  assert.equal(m.training.puzzle.rating, 1400);
  assert.deepEqual(m.training.puzzle.done, ["p1", "p2", "p3"]);
  assert.deepEqual(m.training.puzzle.themes.fork, { ok: 5, n: 8 });
  assert.equal(m.training.openings.x.errors.a, 2);
  assert.deepEqual(m.training.daily, { last: "2026-12-25", streak: 1 });
  assert.equal(m.explanations.k, "texto");
});
test("importing twice changes nothing, and an empty device gets everything", () => {
  const once = mergeData(fresh, old);
  assert.deepEqual(mergeData(once, old), once);
  const empty = { history: null, mistakes: null, training: null, explanations: null };
  assert.deepEqual(mergeData(empty, old).training, old.training);
  assert.deepEqual(mergeData(old, empty).training, old.training);
});
test("rejects text that is not a backup", () => {
  assert.throws(() => parseBackup("{\"app\":\"treinador"), /cortado/);
  assert.throws(() => parseBackup("[]"), /não é uma cópia/);
  assert.throws(() => parseBackup('{"app":"treinador-de-xadrez","version":2,"data":{}}'), /mais recente/);
});
