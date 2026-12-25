// Prompts for the AI coach, shared by the browser (claude.ai artifact) and
// the Cloudflare Worker. Claude never analyses the position by itself:
// language models miscalculate chess. It receives the verified facts (engine
// evaluation, engine lines and the tactical detectors' findings) and only
// turns them into a short lesson. Payloads are built from a whitelist of
// fields with size limits, so the Worker cannot be used as a generic proxy.

export const SYSTEM_PROMPT = `És um treinador de xadrez paciente que ensina um jogador amador \
(cerca de 1000-1500 de rating) a pensar dois ou três lances à frente. Escreves em \
português de Portugal, tratas o jogador por "tu" e nunca usas travessões.

Recebes factos verificados por um motor de xadrez e por detetores táticos exatos. \
Usa apenas esses factos: não inventes lances, variantes nem avaliações que não estejam \
nos dados. Os lances estão em notação portuguesa (C=cavalo, B=bispo, T=torre, D=dama, R=rei).`;

const EXPLAIN_TASK = `Explica este lance ao jogador em 2 a 4 frases curtas:
1. O que aconteceu no lance, de forma concreta.
2. A ideia que o jogador devia ter visto (a ameaça, a peça desprotegida, o lance melhor).
3. Um hábito de pensamento reutilizável para próximas partidas (por exemplo: \
"antes de mexer uma peça, pergunta-te o que ela estava a defender").

Se o lance foi bom, diz porquê em 1 ou 2 frases e não inventes críticas. \
Responde só com o texto da explicação, sem títulos nem listas.`;

const LESSON_TASK = `Isto é o resumo dos erros do jogador numa partida inteira, e a contagem \
dos tipos de erro nas últimas partidas. Escreve a lição desta partida, em texto simples \
sem markdown nem travessões, com esta forma:
- Uma frase sobre o padrão principal (o tipo de erro que mais se repete).
- O momento decisivo da partida: o lance, o que falhou e o que devia ter visto.
- Duas regras concretas de pensamento para a próxima partida, em linhas começadas por "• ".
Máximo de 120 palavras. Se não houve erros graves, elogia o concreto e dá uma regra para continuar a evoluir.`;

const str = (value, max = 300) => (typeof value === "string" ? value.slice(0, max) : null);
const num = (value) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null);
const strList = (value, maxItems = 12, max = 300) =>
  (Array.isArray(value) ? value.slice(0, maxItems).map((v) => str(v, max)).filter(Boolean) : []);
const factTexts = (facts, maxItems = 8) => strList(Array.isArray(facts) ? facts.map((f) => f?.text) : [], maxItems);

// One move: keep only the fields the prompt needs, with size limits.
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
    factos_taticos: factTexts(review.facts),
  };
}

// A whole game: the player's errors plus recurring patterns from past games.
export function sanitizeGame(body) {
  const errors = Array.isArray(body?.errors) ? body.errors.slice(0, 20) : null;
  if (!errors) return null;
  const counts = {};
  if (body.patterns && typeof body.patterns === "object") {
    for (const [k, v] of Object.entries(body.patterns).slice(0, 12)) {
      if (str(k, 40) && num(v) !== null) counts[k.slice(0, 40)] = num(v);
    }
  }
  return {
    resultado: str(body.result, 80),
    nivel_do_bot: str(body.level, 40),
    cor_do_jogador: body.color === "b" ? "pretas" : "brancas",
    lances_do_jogador: num(body.moves),
    erros: errors.map((e) => ({
      lance: num(e?.number),
      jogado: str(e?.move_san, 20),
      classificacao: str(e?.label, 30),
      vitoria_antes_depois_pct: [num(e?.win_before), num(e?.win_after)],
      melhor_lance: str(e?.best_move_san, 20),
      factos: factTexts(e?.facts, 4),
    })).filter((e) => e.jogado),
    tipos_de_erro_ultimas_partidas: counts,
  };
}

export function buildPrompt(payload) {
  return `${EXPLAIN_TASK}\n\nDados do lance:\n${JSON.stringify(payload, null, 2)}`;
}

export function buildLessonPrompt(payload) {
  return `${LESSON_TASK}\n\nDados da partida:\n${JSON.stringify(payload, null, 2)}`;
}

const PUZZLE_TASK = `Isto é um puzzle tático já resolvido (a solução vem de uma base de dados \
verificada). Explica a ideia ao jogador em 2 a 3 frases curtas: qual era o padrão tático, \
porque é que o primeiro lance funciona e que sinal na posição devia ter feito o jogador \
procurar este padrão. Usa apenas a linha dada, sem inventar lances. Texto simples, sem títulos.`;

export function sanitizePuzzle(body) {
  const fen = str(body?.fen, 100);
  const line = strList(body?.line, 12, 12);
  if (!fen || !line.length) return null;
  return {
    posicao_fen: fen,
    jogador_com_as: body.color === "b" ? "pretas" : "brancas",
    lance_do_adversario_antes: line[0],
    solucao_do_jogador: line.slice(1),
    temas: strList(body?.themes, 6, 40),
  };
}

export function buildPuzzlePrompt(payload) {
  return `${PUZZLE_TASK}\n\nDados do puzzle:\n${JSON.stringify(payload, null, 2)}`;
}
