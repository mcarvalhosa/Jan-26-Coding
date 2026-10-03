// Tests for the coach Worker: validation, access code and the Claude request.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRequest, explain, sanitize } from "../worker/coach.js";
import worker from "../worker/index.js";

const REVIEW = {
  move_san: "Ba6", label: "Erro grave", win_before: 54, win_after: 18, best_move_san: "Cc3",
  best_line_san: ["Cc3", "d5"], reply_line_san: ["Cxa6"],
  facts: [{ text: "O teu bispo em a6 fica pendurado." }], summary: "x",
};
const FEN = "rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";

const post = (body, headers = {}) => new Request("https://x/api/coach/explain", {
  method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
});

function fakeClient(reply, calls) {
  return () => ({ beta: { messages: { create: async (params) => { calls.push(params); return reply; } } } });
}

const OK = { stop_reason: "end_turn", usage: {}, content: [{ type: "thinking", thinking: "" }, { type: "text", text: "Antes de mexer o bispo, vê quem o ataca." }] };

test("sanitize keeps only whitelisted fields and truncates", () => {
  const payload = sanitize({ fen: FEN, review: { ...REVIEW, facts: [{ text: "a".repeat(1000) }], extra: "ignorar" } });
  assert.equal(payload.lance_jogado, "Ba6");
  assert.equal(payload.factos_taticos[0].length, 300);
  assert.ok(!JSON.stringify(payload).includes("ignorar"));
  assert.equal(sanitize({ fen: FEN, review: {} }), null);
  assert.equal(sanitize({ review: REVIEW }), null);
});

test("request uses Opus with low effort and server-side fallbacks by default", () => {
  const req = buildRequest(sanitize({ fen: FEN, review: REVIEW }), {});
  assert.equal(req.model, "claude-opus-5-5");
  assert.deepEqual(req.output_config, { effort: "low" });
  assert.equal(req.fallbacks, "default");
  assert.deepEqual(req.betas, ["server-side-fallback-2026-07-01"]);
  assert.match(req.messages[0].content, /O teu bispo em a6 fica pendurado/);
});

test("Haiku requests omit effort and fallbacks", () => {
  const req = buildRequest(sanitize({ fen: FEN, review: REVIEW }), { COACH_MODEL: "claude-haiku-4-5" });
  assert.equal(req.output_config, undefined);
  assert.equal(req.fallbacks, undefined);
});

test("explain returns Claude's text", async () => {
  const calls = [];
  const res = await explain(post({ fen: FEN, review: REVIEW }), { ANTHROPIC_API_KEY: "k" }, fakeClient(OK, calls));
  assert.deepEqual(await res.json(), { text: "Antes de mexer o bispo, vê quem o ataca.", source: "claude" });
  assert.equal(calls.length, 1);
});

test("explain without a key is unavailable", async () => {
  const res = await explain(post({ fen: FEN, review: REVIEW }), {}, fakeClient(OK, []));
  assert.equal(res.status, 503);
});

test("access code is enforced", async () => {
  const env = { ANTHROPIC_API_KEY: "k", COACH_ACCESS_CODE: "torre" };
  const calls = [];
  assert.equal((await explain(post({ fen: FEN, review: REVIEW }), env, fakeClient(OK, calls))).status, 401);
  assert.equal((await explain(post({ fen: FEN, review: REVIEW }, { "x-coach-code": "errado" }), env, fakeClient(OK, calls))).status, 401);
  assert.equal(calls.length, 0);
  assert.equal((await explain(post({ fen: FEN, review: REVIEW }, { "x-coach-code": "torre" }), env, fakeClient(OK, calls))).status, 200);
});

test("invalid body is rejected before calling the API", async () => {
  const calls = [];
  const res = await explain(post({ fen: FEN, review: { label: "x" } }), { ANTHROPIC_API_KEY: "k" }, fakeClient(OK, calls));
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test("refusal yields no text", async () => {
  const res = await explain(post({ fen: FEN, review: REVIEW }), { ANTHROPIC_API_KEY: "k" },
    fakeClient({ stop_reason: "refusal", usage: {}, content: [] }, []));
  assert.deepEqual(await res.json(), { text: null, source: "refusal" });
});

test("router: status endpoint and static fallthrough", async () => {
  const status = await worker.fetch(new Request("https://x/api/coach/status"), { ANTHROPIC_API_KEY: "k" });
  assert.deepEqual(await status.json(), { available: true, needs_code: false });
  const asset = await worker.fetch(new Request("https://x/index.html"), { ASSETS: { fetch: async () => new Response("page") } });
  assert.equal(await asset.text(), "page");
});
