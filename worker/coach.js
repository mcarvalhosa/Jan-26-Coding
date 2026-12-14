// Natural-language coaching with Claude.
//
// Claude never analyses the position by itself: language models miscalculate
// chess. It receives the verified facts (engine evaluation, engine lines and
// the tactical detectors' findings) and only turns them into a short lesson.
// The prompt is built here on the server from a whitelist of fields, so the
// endpoint cannot be used as a general-purpose proxy to the API.

import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, buildLessonPrompt, buildPrompt, buildPuzzlePrompt, sanitize, sanitizeGame, sanitizePuzzle } from "../web/js/coach/prompt.js";

export { SYSTEM_PROMPT, sanitize, sanitizeGame };

const DEFAULT_MODEL = "claude-opus-5-5";
// Thinking counts towards this; it also caps the worst-case cost per call.
const MAX_TOKENS = 2000;

export function buildRequest(payload, env, prompt = buildPrompt(payload)) {
  const model = env.COACH_MODEL || DEFAULT_MODEL;
  const request = {
    model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: prompt }],
  };
  // Effort and server-side fallbacks are not available on Haiku 4.5.
  if (!model.startsWith("claude-haiku")) {
    request.output_config = { effort: env.COACH_EFFORT || "low" };
    request.betas = ["server-side-fallback-2026-07-01"];
    request.fallbacks = "default";
  }
  return request;
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

export function coachStatus(env) {
  return json({ available: Boolean(env.ANTHROPIC_API_KEY), needs_code: Boolean(env.COACH_ACCESS_CODE) });
}

export async function explain(request, env, makeClient = (key) => new Anthropic({ apiKey: key })) {
  if (request.method !== "POST") return json({ error: "Usa POST." }, 405);
  if (!env.ANTHROPIC_API_KEY) return json({ error: "Treinador IA não configurado." }, 503);
  if (env.COACH_ACCESS_CODE && request.headers.get("x-coach-code") !== env.COACH_ACCESS_CODE) {
    return json({ error: "Código do treinador inválido." }, 401);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: "JSON inválido." }, 400); }
  const [sanitizeFor, promptFor] = { lesson: [sanitizeGame, buildLessonPrompt], puzzle: [sanitizePuzzle, buildPuzzlePrompt] }[body?.kind] || [sanitize, buildPrompt];
  const payload = sanitizeFor(body);
  if (!payload) return json({ error: "Pedido inválido." }, 400);

  const client = makeClient(env.ANTHROPIC_API_KEY);
  let response;
  try {
    response = await client.beta.messages.create(
      buildRequest(payload, env, promptFor(payload)));
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return json({ error: "Chave da API inválida." }, 502);
    if (error instanceof Anthropic.RateLimitError) return json({ error: "Demasiados pedidos, tenta daqui a pouco." }, 429);
    if (error instanceof Anthropic.APIError) {
      console.error("Anthropic API error", error.status, error.message);
      return json({ error: "A API do Claude falhou." }, 502);
    }
    throw error;
  }

  console.log("coach usage", JSON.stringify(response.usage));
  if (response.stop_reason === "refusal") return json({ text: null, source: "refusal" });
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  return json({ text: text || null, source: "claude" });
}
