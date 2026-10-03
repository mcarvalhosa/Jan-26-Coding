// Natural-language coaching with Claude.
//
// Claude never analyses the position by itself: language models miscalculate
// chess. It receives the verified facts (engine evaluation, engine lines and
// the tactical detectors' findings) and only turns them into a short lesson.
// The prompt is built here on the server from a whitelist of fields, so the
// endpoint cannot be used as a general-purpose proxy to the API.

import Anthropic from "@anthropic-ai/sdk";

export const SYSTEM_PROMPT = `És um treinador de xadrez paciente que ensina um jogador amador \
(cerca de 1000-1500 de rating) a pensar dois ou três lances à frente. Escreves em \
português de Portugal, tratas o jogador por "tu" e nunca usas travessões.

Recebes factos verificados por um motor de xadrez e por detetores táticos exatos. \
Usa apenas esses factos: não inventes lances, variantes nem avaliações que não estejam \
nos dados. Os lances estão em notação portuguesa (C=cavalo, B=bispo, T=torre, D=dama, R=rei).

Responde em 2 a 4 frases curtas:
1. O que aconteceu no lance, de forma concreta.
2. A ideia que o jogador devia ter visto (a ameaça, a peça desprotegida, o lance melhor).
3. Um hábito de pensamento reutilizável para próximas partidas (por exemplo: \
"antes de mexer uma peça, pergunta-te o que ela estava a defender").

Se o lance foi bom, diz porquê em 1 ou 2 frases e não inventes críticas.`;

const DEFAULT_MODEL = "claude-opus-5-5";
// Thinking counts towards this; it also caps the worst-case cost per call.
const MAX_TOKENS = 2000;

const str = (value, max = 300) => (typeof value === "string" ? value.slice(0, max) : null);
const num = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const strList = (value, maxItems = 12) => (Array.isArray(value) ? value.slice(0, maxItems).map((v) => str(v)).filter(Boolean) : []);

// Keep only the fields the prompt needs, with size limits.
export function sanitize(body) {
  const review = body?.review;
  const fen = str(body?.fen, 100);
  if (!fen || !review || typeof review !== "object" || !str(review.move_san, 20)) return null;
  return {
    posicao_antes_fen: fen,
    lance_jogado: str(review.move_san, 20),
    classificacao: str(review.label, 30),
    probabilidade_vitoria_antes_pct: num(review.win_before),
    probabilidade_vitoria_depois_pct: num(review.win_after),
    melhor_lance_do_motor: str(review.best_move_san, 20),
    linha_principal_do_motor: strList(review.best_line_san),
    melhor_resposta_do_adversario: strList(review.reply_line_san),
    factos_taticos: strList(Array.isArray(review.facts) ? review.facts.map((f) => f?.text) : [], 8),
  };
}

export function buildPrompt(payload) {
  return `Explica este lance ao jogador com base nestes dados:\n\n${JSON.stringify(payload, null, 2)}`;
}

export function buildRequest(payload, env) {
  const model = env.COACH_MODEL || DEFAULT_MODEL;
  const request = {
    model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildPrompt(payload) }],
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
  const payload = sanitize(body);
  if (!payload) return json({ error: "Pedido inválido." }, 400);

  const client = makeClient(env.ANTHROPIC_API_KEY);
  let response;
  try {
    response = await client.beta.messages.create(buildRequest(payload, env));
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
