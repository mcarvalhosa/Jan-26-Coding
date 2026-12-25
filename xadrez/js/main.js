import { initBackup } from "./backup.js";
import { prepareOffline } from "./offline.js";
import { Chess } from "./vendor/chess.js";
import { Board } from "./board.js";
import { Engine, formatScore, negate, winPercent } from "./engine.js";
import { positionInsights } from "./coach/tactics.js";
import { reviewMove as explainMove } from "./coach/review.js";
import { SYSTEM_PROMPT, buildLessonPrompt, buildPrompt, buildPuzzlePrompt, sanitize, sanitizeGame, sanitizePuzzle } from "./coach/prompt.js";
import { addMistake, initTraining } from "./train.js";

const ENGINE_URL = "engine/stockfish-18-lite-single.js";

// Elo labels are rough guides; the lite engine at low skill plays loosely.
const LEVELS = [
  { name: "Iniciante (~800)", options: { UCI_LimitStrength: false, "Skill Level": 0 }, go: { depth: 1 } },
  { name: "Principiante (~1100)", options: { UCI_LimitStrength: false, "Skill Level": 3 }, go: { depth: 4, movetime: 300 } },
  { name: "Intermédio (~1400)", options: { "Skill Level": 20, UCI_LimitStrength: true, UCI_Elo: 1400 }, go: { movetime: 400 } },
  { name: "Clube (~1700)", options: { "Skill Level": 20, UCI_LimitStrength: true, UCI_Elo: 1700 }, go: { movetime: 500 } },
  { name: "Forte (~2000)", options: { "Skill Level": 20, UCI_LimitStrength: true, UCI_Elo: 2000 }, go: { movetime: 600 } },
  { name: "Mestre (~2500)", options: { "Skill Level": 20, UCI_LimitStrength: true, UCI_Elo: 2500 }, go: { movetime: 800 } },
];
const ERRORS = ["inaccuracy", "mistake", "blunder"];
const SERIOUS = ["mistake", "blunder"];
const WARNINGS = {
  allows_mate: "Este lance permite um xeque-mate.",
  moved_piece_hangs: "A peça que estás a mover pode ficar pendurada.",
  left_hanging: "Este lance deixa uma das tuas peças sem proteção.",
  bad_trade: "Esta troca perde material.",
  ignored_threat: "Há uma ameaça do adversário a que este lance não responde.",
};

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const state = {
  game: new Chess(),
  human: "w",
  level: 2,
  phase: "idle", // human | reviewing | paused | bot | over
  live: null, // latest engine analysis of the current position
  insights: null,
  hintLevel: 0,
  reviews: [], // review per ply (human moves only)
  lastReview: null,
  preview: null,
  whatIf: false,
  hoverArrows: null,
  coachAvailable: false,
  coachNeedsCode: false,
  coach: null, // { via: "claude", sample } inside claude.ai, { via: "worker" } on Cloudflare
  gameReview: null, // { open, lesson, loading } for the end-of-game review panel
  token: 0, // bumped on new game / undo so stale async work is dropped
};

let board, analysis, bot, botLevelApplied = null;
let touchUsed = false; // set on the first touch: phones have no hover
addEventListener("touchstart", () => { touchUsed = true; }, { once: true, passive: true });
window.chessCoach = state; // handy for debugging in the browser console

// ---------------------------------------------------------------- helpers

const sanPt = (san) => san.replace(/[NBRQK]/g, (c) => ({ N: "C", B: "B", R: "T", Q: "D", K: "R" }[c]));
const uciObj = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

function positionOf(chess) {
  const position = {};
  for (const row of chess.board()) {
    for (const cell of row) if (cell) position[cell.square] = cell.color + cell.type;
  }
  return position;
}

function checkSquare(chess) {
  return chess.inCheck() ? chess.findPiece({ type: "k", color: chess.turn() })[0] : null;
}

function pvToSan(fen, pv, max = 12) {
  const chess = new Chess(fen);
  const sans = [];
  for (const uci of pv.slice(0, max)) {
    try { sans.push(sanPt(chess.move(uciObj(uci)).san)); } catch { break; }
  }
  return sans;
}

function numbered(fen, sans) {
  const [, turn, , , , full] = fen.split(" ");
  let n = Number(full);
  let white = turn === "w";
  const out = [];
  sans.forEach((san, i) => {
    if (white) out.push(`${n}. ${san}`);
    else out.push(i === 0 ? `${n}… ${san}` : san);
    if (!white) n++;
    white = !white;
  });
  return out;
}

async function api(path, body, headers = {}) {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json", ...headers } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `${path}: ${response.status}`);
  return data;
}

function opt(id) { return $(id).checked; }

function setStatus(text) { $("status").textContent = text; }
function setThinking(on) { $("thinking").hidden = !on; }

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("chess-coach-settings") || "{}");
    for (const [id, value] of Object.entries(saved)) {
      const el = $(id);
      if (!el) continue;
      if (el.type === "checkbox") el.checked = value; else el.value = value;
    }
  } catch { /* storage unavailable: defaults are fine */ }
}

function saveSettings() {
  const ids = ["opt-color", "opt-level", "opt-live", "opt-arrow", "opt-warn", "opt-pause", "opt-ai", "opt-ai-code"];
  const data = Object.fromEntries(ids.map((id) => [id, $(id).type === "checkbox" ? $(id).checked : $(id).value]));
  try { localStorage.setItem("chess-coach-settings", JSON.stringify(data)); } catch { /* ignore */ }
}

// ---------------------------------------------------------------- rendering

function renderBoard() {
  if (state.preview) {
    const frame = state.preview.frames[state.preview.index];
    board.setPosition(frame.position);
    board.setLastMove(frame.lastMove?.[0], frame.lastMove?.[1]);
    board.setCheck(frame.check);
    board.setInteractive(false);
  } else {
    const game = state.game;
    board.setPosition(positionOf(game));
    const last = game.history({ verbose: true }).at(-1);
    board.setLastMove(last?.from, last?.to);
    board.setCheck(checkSquare(game));
    board.setInteractive(state.phase === "human");
  }
  renderMarks();
}

function renderMarks() {
  const arrows = [];
  const highlights = [];
  if (state.preview?.replay) {
    arrows.push(...(state.preview.frames[state.preview.index].arrows || []));
    if (state.hoverArrows) arrows.push(...state.hoverArrows.arrows.map(([from, to]) => ({ from, to, color: "info" })));
  } else if (state.preview) {
    const next = state.preview.frames[state.preview.index + 1];
    if (next) arrows.push({ from: next.lastMove[0], to: next.lastMove[1], color: "line" });
  } else if (state.hoverArrows) {
    arrows.push(...state.hoverArrows.arrows.map(([from, to]) => ({ from, to, color: "info" })));
    highlights.push(...state.hoverArrows.squares.map((square) => ({ square, cls: "focus" })));
  } else if (state.phase === "human") {
    if (state.hintLevel >= 3 && state.insights) {
      for (const item of state.insights.dangers) {
        arrows.push(...item.arrows.map(([from, to]) => ({ from, to, color: "bad" })));
        highlights.push(...item.squares.map((square) => ({ square, cls: "danger" })));
      }
      for (const item of state.insights.chances) {
        arrows.push(...item.arrows.map(([from, to]) => ({ from, to, color: "info" })));
        highlights.push(...item.squares.map((square) => ({ square, cls: "chance" })));
      }
    }
    const best = state.live?.lines?.[0]?.pv?.[0];
    if (best && opt("opt-arrow") && state.live.fen === state.game.fen()) {
      arrows.push({ from: best.slice(0, 2), to: best.slice(2, 4), color: "best" });
    }
  }
  board.setArrows(arrows);
  board.setHighlights(highlights);
}

function whiteScore(line, fen) {
  return fen.split(" ")[1] === "w" ? line.score : negate(line.score);
}

function renderEval() {
  const bar = $("evalbar");
  const live = state.live;
  bar.classList.toggle("flipped", state.human === "b");
  bar.classList.toggle("hidden-eval", !opt("opt-live"));
  if (!live?.lines?.[0]) return;
  const score = whiteScore(live.lines[0], live.fen);
  $("evalbar-fill").style.height = `${winPercent(score)}%`;
  $("evalbar-label").textContent = formatScore(score).replace("+", "");
}

function renderEngine() {
  const list = $("lines");
  const live = state.live;
  $("engine-depth").textContent = live?.depth ? `profundidade ${live.depth}` : "";
  if (!opt("opt-live")) {
    list.innerHTML = `<li class="muted">Avaliação escondida (ativa nas Ajudas).</li>`;
    return;
  }
  if (!live?.lines?.length) {
    list.innerHTML = `<li class="muted">${state.phase === "bot" ? "O bot está a pensar…" : "…"}</li>`;
    return;
  }
  list.innerHTML = "";
  live.lines.forEach((line, i) => {
    const li = document.createElement("li");
    const sans = numbered(live.fen, pvToSan(live.fen, line.pv, 10));
    li.innerHTML = `<span class="score">${formatScore(whiteScore(line, live.fen))}</span><span class="pv">${escapeHtml(sans.join(" "))}</span>`;
    li.title = "Ver esta linha no tabuleiro";
    li.addEventListener("click", () => startPreview(live.fen, line.pv.slice(0, 12), `Linha ${i + 1} do motor (${formatScore(whiteScore(line, live.fen))})`));
    list.appendChild(li);
  });
}

function renderMoves() {
  const history = state.game.history({ verbose: true });
  const startFull = 1;
  const list = $("moves");
  list.innerHTML = "";
  for (let i = 0; i < history.length; i += 2) {
    list.insertAdjacentHTML("beforeend", `<li class="num">${startFull + i / 2}.</li>`);
    for (const ply of [i, i + 1]) {
      const move = history[ply];
      const review = state.reviews[ply];
      const li = document.createElement("li");
      li.className = `mv ${review?.classification || ""}`;
      if (move) {
        li.textContent = sanPt(move.san) + (review && ERRORS.includes(review.classification) ? review.symbol : "");
        if (review) li.title = `${review.label}: ${review.summary}`;
      }
      list.appendChild(li);
    }
  }
  list.scrollTop = list.scrollHeight;
}

function renderHints() {
  const box = $("hints");
  const hintBtn = $("btn-hint");
  const labels = ["💡 Pedir pista", "💡 Mais uma pista", "💡 Mostrar solução", "💡 Solução à vista"];
  hintBtn.textContent = labels[state.hintLevel];
  hintBtn.disabled = state.phase !== "human" || state.hintLevel >= 3 || !!state.preview;

  if (state.phase === "bot") { box.innerHTML = `<p class="muted">O bot está a pensar…</p>`; return; }
  if (state.phase === "over") { box.innerHTML = `<p class="muted">Jogo terminado.</p>`; return; }
  if (state.phase !== "human") { box.innerHTML = ""; return; }
  const insights = state.insights;
  if (!insights) { box.innerHTML = `<p class="muted">A olhar para a posição…</p>`; return; }

  const field = ["nudge", "nudge", "hint", "solution"][state.hintLevel];
  const items = [];
  const seen = new Set();
  const add = (item, cls) => {
    const text = item[field];
    if (!seen.has(text)) { seen.add(text); items.push(`<li class="${cls}">${escapeHtml(text)}</li>`); }
  };
  if (state.hintLevel === 0) {
    // Automatic safety net: only the vague warning, never the answer.
    if (opt("opt-warn")) insights.dangers.filter((d) => d.severity === "high").forEach((d) => add(d, "danger"));
  } else {
    insights.dangers.forEach((d) => add(d, "danger"));
    insights.chances.forEach((c) => add(c, "chance"));
    const best = state.live?.lines?.[0];
    if (state.hintLevel >= 3 && best && state.live.fen === state.game.fen()) {
      const san = pvToSan(state.live.fen, best.pv, 1)[0];
      if (san) items.push(`<li class="chance">Sugestão do motor: <b>${escapeHtml(san)}</b>.</li>`);
    }
  }
  if (!items.length) {
    box.innerHTML = state.hintLevel === 0
      ? `<p class="muted">A tua vez. Antes de jogar: que xeques, capturas e ameaças existem para os dois lados?</p>`
      : `<p>Não há ameaças nem táticas imediatas. Pensa num plano: desenvolve peças, controla o centro, melhora a tua pior peça.</p>`;
    return;
  }
  const levelName = ["Aviso", "Pista 1/3", "Pista 2/3", "Solução"][state.hintLevel];
  box.innerHTML = `<div class="level">${levelName}</div><ul>${items.join("")}</ul>`;
}

function renderReview() {
  const box = $("review");
  const ctx = state.lastReview;
  if (!ctx) { box.hidden = true; return; }
  const { review, fen, uci, paused, hypothetical } = ctx;
  box.hidden = false;
  const errorish = ERRORS.includes(review.classification);
  const facts = review.facts.map((f, i) => `<li data-fact="${i}">${escapeHtml(f.text)}</li>`).join("");
  const bestLine = review.best_line_san?.length && review.classification !== "best"
    ? `<p class="small">Melhor linha: ${escapeHtml(numbered(fen, review.best_line_san.slice(0, 8)).join(" "))}</p>` : "";
  box.innerHTML = `
    <div class="review-head">
      ${hypothetical ? `<span class="badge">Simulação</span>` : ""}
      <span class="badge ${review.classification}">${escapeHtml(review.label)} ${escapeHtml(review.symbol)}</span>
      <span class="review-move">${escapeHtml(review.move_san)}</span>
    </div>
    <div class="winbar">Probabilidade de vitória: ${Math.round(review.win_before)}% → ${Math.round(review.win_after)}%</div>
    ${facts ? `<ul class="facts">${facts}</ul>` : `<p>${escapeHtml(review.summary)}</p>`}
    ${bestLine}
    <div class="review-actions">
      ${review.best_pv?.length && review.classification !== "best" ? `<button data-act="best">▶ Simular o melhor lance</button>` : ""}
      ${errorish && review.reply_pv?.length ? `<button data-act="punish">⚔ Ver o castigo</button>` : ""}
      ${state.coachAvailable ? `<button data-act="explain">🤖 Explicar com IA</button>` : ""}
      ${!hypothetical && !ctx.historic && errorish ? `<button data-act="undo">↶ Tentar outra vez</button>` : ""}
      ${paused ? `<button data-act="continue" class="primary">Continuar ▶</button>` : ""}
    </div>
    ${ctx.explanation ? `<p class="ai-text">${escapeHtml(ctx.explanation)}</p>` : ""}
    ${ctx.historic ? `<p class="muted small">Lance ${ctx.number} da partida. Usa os botões para ver a linha no tabuleiro.</p>` : ""}`;

  box.querySelectorAll("[data-fact]").forEach((li) => {
    const fact = review.facts[Number(li.dataset.fact)];
    if (!fact.arrows?.length && !fact.squares?.length) return;
    li.classList.add("has-arrows");
    li.classList.toggle("active", state.hoverArrows === fact);
    // Mouse: show while hovering. Touch has no hover, so a tap toggles the
    // arrows and brings the board into view.
    li.addEventListener("mouseenter", (e) => { if (e.pointerType !== "touch" && !touchUsed) { state.hoverArrows = fact; renderMarks(); } });
    li.addEventListener("mouseleave", () => { if (!touchUsed) { state.hoverArrows = null; renderMarks(); } });
    li.addEventListener("click", () => {
      state.hoverArrows = state.hoverArrows === fact && touchUsed ? null : fact;
      box.querySelectorAll("[data-fact]").forEach((el) => el.classList.toggle("active", el === li && state.hoverArrows === fact));
      renderMarks();
      if (touchUsed) $("board").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
  box.querySelectorAll("[data-act]").forEach((btn) => btn.addEventListener("click", () => {
    const act = btn.dataset.act;
    if (act === "best") startPreview(fen, review.best_pv, `Melhor lance: ${review.best_move_san}`);
    if (act === "punish") startPreview(fen, [uci, ...review.reply_pv], `Depois de ${review.move_san}, o adversário responde assim`);
    if (act === "explain") explain(ctx, btn);
    if (act === "undo") takeBack();
    if (act === "continue") { ctx.paused = false; renderReview(); botTurn(); }
  }));
}

function renderAll() {
  renderBoard();
  renderEval();
  renderEngine();
  renderMoves();
  renderHints();
  renderReview();
  renderPreviewBar();
  renderGameReview();
  $("btn-whatif").setAttribute("aria-pressed", String(state.whatIf));
  $("btn-whatif").disabled = state.phase !== "human" && !state.whatIf;
  $("btn-undo").disabled = !state.game.history().some((_, i) => (i % 2 === 0) === (state.human === "w"));
  $("tag-top").textContent = `Bot · ${LEVELS[state.level].name}`;
  $("header-level").textContent = `Bot · ${LEVELS[state.level].name}`;
  $("tag-bottom").classList.toggle("whatif", state.whatIf);
  $("tag-bottom").textContent = state.whatIf ? "Tu · modo simulação (os lances não contam)" : "Tu";
}

// ---------------------------------------------------------------- preview

function startPreview(fen, pv, title) {
  stopPreviewTimer();
  const chess = new Chess(fen);
  const frames = [{ position: positionOf(chess), lastMove: null, check: checkSquare(chess) }];
  const sans = [];
  for (const uci of pv) {
    let move;
    try { move = chess.move(uciObj(uci)); } catch { break; }
    sans.push(sanPt(move.san));
    frames.push({ position: positionOf(chess), lastMove: [move.from, move.to], check: checkSquare(chess) });
  }
  if (frames.length < 2) return;
  state.preview = { fen, frames, sans, title, index: 0, timer: null };
  state.hoverArrows = null;
  renderAll();
  playPreview();
}

function renderPreviewBar() {
  const bar = $("preview-bar");
  const p = state.preview;
  bar.hidden = !p;
  if (!p) return;
  $("preview-title").textContent = p.replay ? (p.frames[p.index].title || p.title) : p.title;
  const labels = numbered(p.fen, p.sans);
  $("preview-moves").innerHTML = labels
    .map((label, i) => {
      const cls = p.frames[i + 1]?.cls;
      return `<span data-jump="${i + 1}" class="${i + 1 === p.index ? "current" : ""} ${cls && ERRORS.includes(cls) ? `mv ${cls}` : ""}">${escapeHtml(label)}</span>`;
    })
    .join(" ");
  document.querySelectorAll("[data-preview=preverr], [data-preview=nexterr]").forEach((b) => { b.hidden = !p.replay; });
  if (p.replay) replayFrameChanged();
  const cur = $("preview-moves").querySelector(".current");
  if (cur) { const box = $("preview-moves"); box.scrollTop += cur.getBoundingClientRect().top - box.getBoundingClientRect().top - 24; }
  $("preview-moves").querySelectorAll("[data-jump]").forEach((el) => el.addEventListener("click", () => {
    stopPreviewTimer();
    p.index = Number(el.dataset.jump);
    renderBoard();
    renderPreviewBar();
  }));
  $("preview-play").textContent = p.timer ? "⏸" : "▶";
}

// Replay the whole game move by move. Each of your moves shows what you
// played (red if it was an error) and the engine's move (green), and the
// coach panel shows that move's review.
function startReplay(atPly = 0) {
  stopPreviewTimer();
  const history = state.game.history({ verbose: true });
  if (!history.length) return;
  const chess = new Chess();
  const startFen = chess.fen();
  const frames = [{ position: positionOf(chess), lastMove: null, check: null, title: "Início da partida" }];
  const sans = [];
  history.forEach((move, ply) => {
    chess.move(move.san);
    sans.push(sanPt(move.san));
    const review = state.reviews[ply];
    const moveNo = `${Math.floor(ply / 2) + 1}${ply % 2 ? "…" : "."}`;
    const frame = { position: positionOf(chess), lastMove: [move.from, move.to], check: checkSquare(chess), ply, review };
    if (review) {
      const bad = ERRORS.includes(review.classification);
      frame.cls = review.classification;
      frame.arrows = [{ from: move.from, to: move.to, color: bad ? "bad" : "good" }];
      const best = review.best_pv?.[0];
      if (best && best !== move.from + move.to + (move.promotion || "")) frame.arrows.push({ from: best.slice(0, 2), to: best.slice(2, 4), color: "best" });
      frame.title = `${moveNo} ${review.move_san}${review.symbol} · ${review.label} · vitória ${Math.round(review.win_before)}% → ${Math.round(review.win_after)}%${best && bad ? ` · melhor: ${review.best_move_san}` : ""}`;
    } else {
      frame.title = `${moveNo} ${sanPt(move.san)} (bot)`;
    }
    frames.push(frame);
  });
  state.preview = { fen: startFen, frames, sans, title: "Revisão da partida", index: Math.min(atPly + 1, frames.length - 1), timer: null, replay: true };
  state.hoverArrows = null;
  analysis.stop();
  renderAll();
  $("board").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function replayFrameChanged() {
  const p = state.preview;
  const frame = p.frames[p.index];
  const review = frame.review || p.frames[p.index - 1]?.review;
  const ctx = review ? { review, fen: review.fen, uci: review.uci, paused: false, historic: true, number: review.number } : null;
  if (state.lastReview?.review !== review) {
    state.hoverArrows = null;
    state.lastReview = ctx;
    renderReview();
  }
  renderGameChart();
}

function playPreview() {
  const p = state.preview;
  if (!p) return;
  if (p.index >= p.frames.length - 1) p.index = 0;
  p.timer = setInterval(() => {
    if (p.index >= p.frames.length - 1) { stopPreviewTimer(); renderPreviewBar(); return; }
    p.index++;
    renderBoard();
    renderPreviewBar();
  }, 900);
  renderBoard();
  renderPreviewBar();
}

function stopPreviewTimer() {
  if (state.preview?.timer) { clearInterval(state.preview.timer); state.preview.timer = null; }
}

function exitPreview() {
  stopPreviewTimer();
  if (state.preview?.replay) { state.lastReview = null; state.hoverArrows = null; }
  state.preview = null;
  renderAll();
  if (state.phase === "human") startLiveAnalysis();
}

function previewControl(action) {
  const p = state.preview;
  if (!p) return;
  if (action === "exit") return exitPreview();
  if (action === "play") { if (p.timer) stopPreviewTimer(); else playPreview(); renderPreviewBar(); return; }
  stopPreviewTimer();
  if (action === "start") p.index = 0;
  if (action === "prev") p.index = Math.max(0, p.index - 1);
  if (action === "next") p.index = Math.min(p.frames.length - 1, p.index + 1);
  if (action === "preverr" || action === "nexterr") {
    const errs = p.frames.map((f, i) => (ERRORS.includes(f.cls) ? i : -1)).filter((i) => i >= 0);
    const target = action === "nexterr" ? errs.find((i) => i > p.index) : errs.reverse().find((i) => i < p.index);
    if (target !== undefined) p.index = target;
  }
  renderBoard();
  renderPreviewBar();
}

// ---------------------------------------------------------------- game flow

function startLiveAnalysis() {
  const fen = state.game.fen();
  analysis.search(fen, {
    depth: 20,
    multipv: 3,
    onInfo: (snapshot) => {
      if (state.game.fen() !== fen) return;
      state.live = snapshot;
      renderEval();
      renderEngine();
      if (!state.preview) renderMarks();
    },
  }).then((result) => {
    if (result && state.game.fen() === fen) { state.live = result; renderEngine(); renderEval(); }
  });
}

function startHumanTurn() {
  state.phase = "human";
  state.hintLevel = 0;
  state.insights = null;
  state.live = null;
  renderAll();
  const token = state.token;
  const fen = state.game.fen();
  // Let the board paint first; the detectors take a few milliseconds.
  setTimeout(() => {
    if (token !== state.token || state.game.fen() !== fen) return;
    try { state.insights = positionInsights(fen); } catch (err) {
      console.error(err);
      state.insights = { dangers: [], chances: [] };
    }
    renderHints();
    renderMarks();
  }, 0);
  if (!state.preview) startLiveAnalysis();
}

// Engine numbers for a move + server-side explanation.
async function reviewMove(fen, uci) {
  let pre = state.live;
  if (!(pre && pre.fen === fen && pre.depth >= 12 && pre.lines[0])) {
    pre = await analysis.search(fen, { depth: 12, movetime: 1500 });
  }
  const best = pre?.lines?.[0];
  if (!best) return null;
  const after = new Chess(fen);
  after.move(uciObj(uci));
  let reply = null;
  if (!after.isGameOver()) {
    const post = await analysis.search(after.fen(), { depth: 13, movetime: 1500 });
    if (!post) return null;
    reply = post.lines[0] || null;
  }
  return explainMove({
    fen,
    move: uci,
    evalBefore: best.score,
    evalAfter: reply ? negate(reply.score) : { cp: 0 },
    bestMove: best.pv[0],
    bestPv: best.pv.slice(0, 12),
    replyPv: reply ? reply.pv.slice(0, 12) : [],
  });
}

// On a phone the coach panel sits under the board: bring it into view when
// it has a warning or a review, without scrolling the board away if it fits.
function revealCoach() {
  if (!window.matchMedia("(max-width: 960px)").matches) return;
  requestAnimationFrame(() => $("panel-coach").scrollIntoView({ behavior: "smooth", block: "nearest" }));
}

function askConfirm(review) {
  return new Promise((resolve) => {
    const box = $("confirm");
    const fact = review.facts.find((f) => WARNINGS[f.kind]);
    const warning = fact ? WARNINGS[fact.kind] : `O motor considera este lance um ${review.label.toLowerCase()}.`;
    box.hidden = false;
    revealCoach();
    box.innerHTML = `
      <p><b>⚠ Cuidado com ${escapeHtml(review.move_san)}!</b> ${escapeHtml(warning)}</p>
      <p class="small">Antes de decidir: o que é que o adversário pode fazer a seguir?</p>
      <div class="review-actions">
        <button class="primary" data-choice="rethink">Repensar</button>
        <button data-choice="play">Jogar mesmo assim</button>
      </div>`;
    box.querySelectorAll("[data-choice]").forEach((btn) => btn.addEventListener("click", () => {
      box.hidden = true;
      resolve(btn.dataset.choice === "play");
    }));
  });
}

async function onBoardMove(from, to) {
  const chess = state.game;
  const piece = chess.get(from);
  let promotion = "";
  if (piece?.type === "p" && (to[1] === "8" || to[1] === "1")) {
    promotion = await board.askPromotion(piece.color, to);
    if (!promotion) { renderBoard(); return; }
  }
  const uci = from + to + promotion;
  if (state.whatIf) simulateWhatIf(uci);
  else handleHumanMove(uci);
}

async function handleHumanMove(uci) {
  const token = state.token;
  state.hoverArrows = null; // a tapped review arrow belongs to the previous move
  const fen = state.game.fen();
  state.phase = "reviewing";
  state.lastReview = null;
  $("confirm").hidden = true;

  const tentative = new Chess(fen);
  const move = tentative.move(uciObj(uci));
  board.setPosition(positionOf(tentative));
  board.setLastMove(move.from, move.to);
  board.setCheck(checkSquare(tentative));
  board.setInteractive(false);
  board.setArrows([]);
  board.setHighlights([]);
  renderHints();
  setThinking(true);

  let review = null;
  try { review = await reviewMove(fen, uci); } catch (err) { console.error(err); }
  setThinking(false);
  if (token !== state.token) return;

  if (review && opt("opt-warn") && SERIOUS.includes(review.classification)) {
    const playAnyway = await askConfirm(review);
    if (token !== state.token) return;
    if (!playAnyway) {
      state.phase = "human";
      renderAll();
      startLiveAnalysis();
      return;
    }
  }

  const ply = state.game.history().length;
  state.game.move(uciObj(uci));
  state.reviews[ply] = review;
  if (review) Object.assign(review, { fen, uci, ply, number: Math.floor(ply / 2) + 1 });
  if (review && SERIOUS.includes(review.classification) && review.best_pv?.[0]) {
    addMistake({ fen, best: review.best_pv[0], bestSan: review.best_move_san, played: uci, playedSan: review.move_san,
      text: review.facts.find((f) => f.kind !== "better_move")?.text || "", cls: review.classification });
  }
  const pause = review && opt("opt-pause") && SERIOUS.includes(review.classification) && !state.game.isGameOver();
  state.lastReview = review ? { review, fen, uci, paused: pause } : null;
  if (review && ERRORS.includes(review.classification)) revealCoach();
  if (review && state.coachAvailable && opt("opt-ai") && SERIOUS.includes(review.classification)) {
    explain(state.lastReview);
  }

  if (state.game.isGameOver()) return endGame();
  if (pause) {
    state.phase = "paused";
    state.live = null;
    renderAll();
    return;
  }
  botTurn();
}

async function simulateWhatIf(uci) {
  const token = state.token;
  const fen = state.game.fen();
  board.setInteractive(false);
  setThinking(true);
  let review = null;
  try { review = await reviewMove(fen, uci); } catch (err) { console.error(err); }
  setThinking(false);
  if (token !== state.token || state.game.fen() !== fen) return;
  if (!review) { renderBoard(); return; }
  state.lastReview = { review, fen, uci, hypothetical: true };
  startPreview(fen, [uci, ...review.reply_pv.slice(0, 7)], `E se jogasses ${review.move_san}? (${review.label})`);
}

async function botTurn() {
  state.phase = "bot";
  state.hoverArrows = null;
  state.live = null;
  renderAll();
  const token = state.token;
  const fen = state.game.fen();
  const level = LEVELS[state.level];
  if (botLevelApplied !== state.level) {
    await bot.setOptions(level.options);
    botLevelApplied = state.level;
  }
  const started = performance.now();
  const result = await bot.search(fen, level.go);
  if (token !== state.token || !result?.bestmove) return;
  await sleep(Math.max(0, 450 - (performance.now() - started)));
  if (token !== state.token) return;
  state.game.move(uciObj(result.bestmove));
  if (state.game.isGameOver()) return endGame();
  startHumanTurn();
}

function endGame() {
  state.phase = "over";
  const g = state.game;
  let text;
  if (g.isCheckmate()) text = g.turn() === state.human ? "Xeque-mate. O bot ganhou." : "Xeque-mate! Ganhaste. 🎉";
  else if (g.isStalemate()) text = "Empate por afogamento (rei sem lances legais).";
  else if (g.isThreefoldRepetition()) text = "Empate por repetição.";
  else if (g.isInsufficientMaterial()) text = "Empate por material insuficiente.";
  else text = "Empate.";
  $("result").hidden = false;
  $("result").textContent = text;
  analysis.stop();
  state.result = text;
  saveGameToHistory(text);
  state.gameReview = { open: true, lesson: null, loading: false };
  renderAll();
}

function takeBack() {
  const history = state.game.history({ verbose: true });
  if (!history.some((m) => m.color === state.human)) return;
  state.token++;
  bot.stop();
  analysis.stop();
  stopPreviewTimer();
  state.preview = null;
  state.lastReview = null;
  state.gameReview = null;
  $("confirm").hidden = true;
  $("result").hidden = true;
  while (state.game.history().length) {
    const ply = state.game.history().length - 1;
    const undone = state.game.undo();
    state.reviews.length = ply;
    if (undone.color === state.human) break;
  }
  if (state.game.turn() === state.human) startHumanTurn(); else botTurn();
}

// Explanations are cached per position+move so the same lesson is never paid twice.
function cachedExplanation(key) {
  try { return JSON.parse(localStorage.getItem("chess-coach-explanations") || "{}")[key] || null; } catch { return null; }
}

function storeExplanation(key, text) {
  try {
    const all = JSON.parse(localStorage.getItem("chess-coach-explanations") || "{}");
    all[key] = text;
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - 300))) delete all[old];
    localStorage.setItem("chess-coach-explanations", JSON.stringify(all));
  } catch { /* storage unavailable */ }
}

// Asks the coach. Inside claude.ai the page uses the viewer's own Claude
// plan (no API key, no bill); on Cloudflare it goes through the Worker.
async function askCoach(kind, body, onText) {
  if (state.coach?.via === "claude") {
    const build = { lesson: [sanitizeGame, buildLessonPrompt], puzzle: [sanitizePuzzle, buildPuzzlePrompt] }[kind] || [sanitize, buildPrompt];
    const payload = build[0](body);
    if (!payload) throw new Error("pedido inválido.");
    const task = build[1](payload);
    try {
      const { text } = await state.coach.sample(`${SYSTEM_PROMPT}\n\n${task}`, {
        onText: ({ text }) => onText?.(text),
        cache: { gcTime: 86400000 },
      });
      return text.trim();
    } catch (err) {
      if (["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(err?.code)) {
        state.coachAvailable = false;
        $("opt-ai").checked = false;
        $("opt-ai").disabled = true;
        throw new Error("o treinador IA não foi autorizado nesta página.");
      }
      if (err?.code === "rate_limited") throw new Error("atingiste o limite de utilização do Claude por agora. Tenta mais tarde.");
      if (err?.code === "refused") throw new Error("o Claude não quis responder a este pedido.");
      throw new Error("a ligação ao Claude falhou. Tenta outra vez.");
    }
  }
  const result = await api("api/coach/explain", { kind, ...body }, { "x-coach-code": $("opt-ai-code").value.trim() });
  return result.text;
}

async function explain(ctx, button) {
  const key = `${ctx.fen}|${ctx.uci}`;
  const cached = cachedExplanation(key);
  if (cached) {
    ctx.explanation = cached;
    if (state.lastReview === ctx) renderReview();
    return;
  }
  if (button) { button.disabled = true; button.textContent = "🤖 A pensar…"; }
  const show = (text) => {
    ctx.explanation = text;
    if (state.lastReview !== ctx) return;
    const el = $("review").querySelector(".ai-text");
    if (el) el.textContent = text; else renderReview();
  };
  try {
    const text = await askCoach("explain", { fen: ctx.fen, review: ctx.review }, show);
    ctx.explanation = text || ctx.review.summary;
    if (text) storeExplanation(key, text);
  } catch (err) {
    console.error(err);
    ctx.explanation = `Não consegui obter a explicação: ${err.message}`;
  }
  if (state.lastReview === ctx) renderReview();
}

// ---------------------------------------------------------------- game review

const HISTORY_KEY = "chess-coach-history";

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch { return []; }
}

function gameErrors() {
  return state.reviews.filter((r) => r && ERRORS.includes(r.classification));
}

// Opening: the first 10 moves. Endgame: at most 6 pieces besides kings and pawns.
function phaseOf(review) {
  if (review.number <= 10) return "opening";
  const pieces = (review.fen.split(" ")[0].match(/[nbrqNBRQ]/g) || []).length;
  return pieces <= 6 ? "endgame" : "middlegame";
}

function saveGameToHistory(result) {
  const reviews = state.reviews.filter(Boolean);
  if (!reviews.length) return;
  const entry = {
    date: Date.now(),
    result,
    level: state.level,
    color: state.human,
    moves: reviews.length,
    counts: Object.fromEntries(["blunder", "mistake", "inaccuracy"].map((c) => [c, reviews.filter((r) => r.classification === c).length])),
    kinds: gameErrors().flatMap((r) => r.facts.map((f) => f.kind)),
    errors: gameErrors().map((r) => ({ cls: r.classification, kinds: r.facts.map((f) => f.kind), phase: phaseOf(r) })),
  };
  try {
    const history = [...loadHistory(), entry].slice(-30);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch { /* storage unavailable */ }
}

const KIND_NAMES = {
  allows_mate: "deixar mate",
  bad_trade: "trocas que perdem material",
  moved_piece_hangs: "mexer uma peça para uma casa onde fica pendurada",
  ignored_threat: "ignorar ameaças do adversário",
  left_hanging: "deixar peças sem defesa",
  better_move: "não ver um lance melhor",
};

function recurringPatterns() {
  const counts = {};
  for (const game of loadHistory().slice(-10)) {
    for (const kind of game.kinds || []) if (KIND_NAMES[kind]) counts[KIND_NAMES[kind]] = (counts[KIND_NAMES[kind]] || 0) + 1;
  }
  return counts;
}

// Your winning chances after each of your moves; errors are the coloured
// dots. Tap a dot to replay that move.
function renderGameChart() {
  const el = $("game-chart");
  if (!el) return;
  const points = state.reviews.map((r, ply) => (r ? { ply, r } : null)).filter(Boolean);
  if (!points.length) { el.innerHTML = ""; return; }
  const total = Math.max(state.game.history().length, 2);
  const W = el.clientWidth || 320, H = 120, padL = 30, padR = 8, padT = 8, padB = 18;
  const x = (ply) => padL + (W - padL - padR) * (ply + 1) / total;
  const y = (pct) => padT + (H - padT - padB) * (1 - pct / 100);
  const first = points[0].r;
  const path = [`M${x(-1).toFixed(1)},${y(first.win_before).toFixed(1)}`, ...points.map(({ ply, r }) => `L${x(ply).toFixed(1)},${y(r.win_after).toFixed(1)}`)].join(" ");
  const current = state.preview?.replay ? state.preview.frames[state.preview.index]?.ply : null;
  const colors = { blunder: "var(--blunder)", mistake: "var(--mistake)", inaccuracy: "var(--inaccuracy)" };
  el.innerHTML = `<svg width="${W}" height="${H}" role="img">
    <line x1="${padL}" x2="${W - padR}" y1="${y(50)}" y2="${y(50)}" class="chart-mid"/>
    <text x="${padL - 4}" y="${y(100) + 4}" class="chart-label" text-anchor="end">100%</text>
    <text x="${padL - 4}" y="${y(50) + 4}" class="chart-label" text-anchor="end">50%</text>
    <text x="${padL - 4}" y="${y(0) + 4}" class="chart-label" text-anchor="end">0%</text>
    <text x="${W - padR}" y="${H - 4}" class="chart-label" text-anchor="end">lance ${Math.ceil(total / 2)}</text>
    ${current !== null && current !== undefined ? `<line x1="${x(current)}" x2="${x(current)}" y1="${padT}" y2="${H - padB}" class="chart-now"/>` : ""}
    <path d="${path}" class="chart-line"/>
    ${points.map(({ ply, r }) => {
      const err = colors[r.classification];
      return `<circle data-ply="${ply}" cx="${x(ply).toFixed(1)}" cy="${y(r.win_after).toFixed(1)}" r="${err ? 6 : 3.5}" fill="${err || "var(--muted)"}" class="chart-dot"/>`;
    }).join("")}
  </svg>`;
  el.querySelectorAll("[data-ply]").forEach((dot) => dot.addEventListener("click", () => {
    const ply = Number(dot.dataset.ply);
    if (state.preview?.replay) { stopPreviewTimer(); state.preview.index = ply + 1; renderBoard(); renderPreviewBar(); }
    else startReplay(ply);
  }));
}

function renderGameReview() {
  const panel = $("panel-game");
  const gr = state.gameReview;
  const reviews = state.reviews.filter(Boolean);
  $("btn-review").disabled = !reviews.length;
  if (!gr?.open || !reviews.length) { panel.hidden = true; return; }
  panel.hidden = false;
  const errors = gameErrors();
  const count = (c) => reviews.filter((r) => r.classification === c).length;
  const good = reviews.filter((r) => !ERRORS.includes(r.classification)).length;
  const patterns = Object.entries(recurringPatterns()).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const games = loadHistory().length;
  $("game-review").innerHTML = `
    <div class="tally">
      <div><b>${good}</b><span>bons lances</span></div>
      <div class="inaccuracy"><b>${count("inaccuracy")}</b><span>imprecisões</span></div>
      <div class="mistake"><b>${count("mistake")}</b><span>erros</span></div>
      <div class="blunder"><b>${count("blunder")}</b><span>erros graves</span></div>
    </div>
    <div id="game-chart" class="game-chart" aria-label="Probabilidade de vitória ao longo da partida"></div>
    <button id="btn-replay" class="primary">▶ Rever lance a lance${errors.length ? " (começa no 1.º erro)" : ""}</button>
    ${errors.length ? `<ol class="error-list">${errors.map((r, i) => `
      <li><button data-err="${i}" class="${r.classification}">
        <span class="err-move">${r.number}. ${escapeHtml(r.move_san)}${escapeHtml(r.symbol)}</span>
        <span class="err-text">${escapeHtml(r.facts[0]?.text || r.summary)}</span>
      </button></li>`).join("")}</ol>`
      : `<p>Nenhum erro nesta partida. Excelente!</p>`}
    ${patterns.length && games > 1 ? `<p class="small">Nas tuas últimas ${Math.min(games, 10)} partidas, o que mais se repete: ${patterns.map(([k, n]) => `${escapeHtml(k)} (${n})`).join(", ")}.</p>` : ""}
    <button id="btn-train-errors">🎯 Treinar os meus erros</button>
    ${state.coachAvailable ? `<button id="btn-lesson" ${gr.loading ? "disabled" : ""}>${gr.loading ? "🤖 A preparar a lição…" : "🤖 Lição da partida com IA"}</button>` : ""}
    ${gr.lesson ? `<p class="ai-text lesson">${escapeHtml(gr.lesson)}</p>${!gr.loading && errors.length ? `<button data-err="0">▶ Ver os erros no tabuleiro</button>` : ""}` : ""}`;
  $("game-review").querySelectorAll("[data-err]").forEach((btn) => btn.addEventListener("click", () => {
    startReplay(errors[Number(btn.dataset.err)].ply);
  }));
  $("btn-replay")?.addEventListener("click", () => startReplay(errors[0]?.ply ?? 0));
  renderGameChart();
  $("btn-lesson")?.addEventListener("click", gameLesson);
}

async function gameLesson() {
  const gr = state.gameReview;
  if (!gr || gr.loading) return;
  gr.loading = true;
  renderGameReview();
  const body = {
    result: state.result || "partida em curso",
    level: LEVELS[state.level].name,
    color: state.human,
    moves: state.reviews.filter(Boolean).length,
    errors: gameErrors().map((r) => ({ number: r.number, move_san: r.move_san, label: r.label, win_before: r.win_before, win_after: r.win_after, best_move_san: r.best_move_san, facts: r.facts })),
    patterns: recurringPatterns(),
  };
  try {
    gr.lesson = await askCoach("lesson", body, (text) => {
      gr.lesson = text;
      const el = $("game-review").querySelector(".lesson");
      if (el) el.textContent = text; else renderGameReview();
    });
  } catch (err) {
    gr.lesson = `Não consegui obter a lição: ${err.message}`;
  }
  gr.loading = false;
  renderGameReview();
}

async function newGame() {
  // An unfinished game still teaches the trainer where you go wrong.
  if (state.phase !== "over" && state.reviews.filter(Boolean).length >= 5) saveGameToHistory("Partida não terminada");
  state.token++;
  stopPreviewTimer();
  bot?.stop();
  analysis?.stop();
  const choice = $("opt-color").value;
  state.human = choice === "random" ? (Math.random() < 0.5 ? "w" : "b") : choice;
  state.level = Number($("opt-level").value);
  state.game = new Chess();
  Object.assign(state, { reviews: [], lastReview: null, preview: null, whatIf: false, live: null, insights: null, hoverArrows: null, gameReview: null, result: null });
  $("result").hidden = true;
  $("confirm").hidden = true;
  board.setOrientation(state.human);
  await Promise.all([bot.newGame(), analysis.newGame()]);
  if (state.human === "w") startHumanTurn(); else botTurn();
}

// ---------------------------------------------------------------- startup

// Inside claude.ai the page can ask Claude on the viewer's plan; otherwise the
// coach API only exists when deployed on Cloudflare with the Worker and a key.
async function checkCoach() {
  const sample = await window.claude?.use?.("sample").catch(() => null);
  if (typeof sample === "function") {
    state.coach = { via: "claude", sample };
    state.coachAvailable = true;
    state.coachNeedsCode = false;
    return;
  }
  if (window.claude) return; // artifact without Claude access: no Worker either
  try {
    const status = await api("api/coach/status");
    state.coach = status.available ? { via: "worker" } : null;
    state.coachAvailable = status.available;
    state.coachNeedsCode = status.needs_code;
  } catch {
    state.coachAvailable = false;
  }
}

function applyCoachState() {
  $("opt-ai").disabled = !state.coachAvailable;
  if (!state.coachAvailable) $("opt-ai").checked = false;
  $("ai-code-row").hidden = !(state.coachAvailable && state.coachNeedsCode);
  setStatus(`Stockfish 18 pronto · ${state.coachAvailable ? "Treinador IA ativo" : "Treinador IA desligado"}`);
  renderReview();
  renderGameReview();
}

async function main() {
  LEVELS.forEach((level, i) => $("opt-level").insertAdjacentHTML("beforeend", `<option value="${i}">${level.name}</option>`));
  $("opt-level").value = "2";
  loadSettings();

  board = new Board($("board"), {
    onMove: onBoardMove,
    canDrag: (square) => state.game.get(square)?.color === state.human,
    legalTargets: (square) => state.game.moves({ square, verbose: true }).map((m) => m.to),
  });
  board.setPosition(positionOf(state.game), { animate: false });

  if (!window.claude && "serviceWorker" in navigator && location.protocol === "https:") {
    prepareOffline();
  }
  setStatus("A carregar o motor Stockfish…");
  $("opt-ai").disabled = true;
  const coachReady = checkCoach();
  analysis = new Engine(ENGINE_URL);
  bot = new Engine(ENGINE_URL);
  await Promise.all([analysis.init({ Hash: 32 }), bot.init({ Hash: 16 })]);
  setStatus("Stockfish 18 pronto · a ligar o treinador IA…");
  coachReady.then(applyCoachState);
  const training = initTraining({
    engineUrl: ENGINE_URL,
    askCoach,
    coachAvailable: () => state.coachAvailable,
  });
  // In the Claude phone app the page can start with a tall empty band above
  // it (room kept for the app's floating buttons). Scroll past it so the tabs
  // sit just under those buttons; elsewhere this does nothing.
  const tuckHeader = () => {
    if (!window.matchMedia("(max-width: 600px)").matches) return;
    const top = document.querySelector(".topbar").getBoundingClientRect().top;
    if (top > 90) window.scrollBy({ top: top - 80 });
  };
  const showTab = (tab) => {
    document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
    $("view-play").hidden = tab !== "play";
    $("view-train").hidden = tab !== "train";
    $("header-level").hidden = tab !== "play";
    if (tab === "train") { analysis.stop(); training.show(); }
    else if (state.phase === "human" && !state.preview) startLiveAnalysis();
    try { localStorage.setItem("chess-coach-tab", tab); } catch { /* storage unavailable */ }
    requestAnimationFrame(tuckHeader);
  };
  setTimeout(tuckHeader, 300);
  document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  if (initBackup()) {
    showTab("train");
    requestAnimationFrame(() => $("panel-backup").scrollIntoView({ block: "center" }));
  }
  document.addEventListener("click", (e) => { if (e.target.closest?.("#btn-train-errors")) showTab("train"); });
  $("btn-review").addEventListener("click", () => {
    state.gameReview = state.gameReview?.open ? { ...state.gameReview, open: false } : { open: true, lesson: state.gameReview?.lesson || null, loading: false };
    renderGameReview();
    if (state.gameReview.open) $("panel-game").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  $("btn-new").addEventListener("click", newGame);
  $("btn-undo").addEventListener("click", takeBack);
  $("btn-hint").addEventListener("click", () => {
    state.hintLevel = Math.min(3, state.hintLevel + 1);
    renderHints();
    renderMarks();
    revealCoach();
  });
  $("btn-whatif").addEventListener("click", () => {
    state.whatIf = !state.whatIf;
    if (!state.whatIf && state.preview) exitPreview(); else renderAll();
  });
  document.querySelectorAll("[data-preview]").forEach((btn) => btn.addEventListener("click", () => previewControl(btn.dataset.preview)));
  document.querySelectorAll("input, select").forEach((el) => el.addEventListener("change", () => {
    saveSettings();
    // Re-rendering on the text field's change (fired on blur) would swallow
    // the click that caused the blur, e.g. on "Explicar com IA".
    if (el.type !== "password" && !state.preview) renderAll();
  }));
  document.addEventListener("keydown", (e) => {
    if (!state.preview) return;
    if (e.key === "ArrowLeft") previewControl("prev");
    if (e.key === "ArrowRight") previewControl("next");
    if (e.key === "Escape") previewControl("exit");
  });

  await newGame();
}

main().catch((err) => {
  console.error(err);
  setStatus(`Erro ao iniciar: ${err.message}`);
});
