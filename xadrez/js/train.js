// Training tab: tactics by theme (real Lichess puzzles), opening drills (book
// trees from lichess-org/chess-openings) and classic endgames played against
// Stockfish. Everything is checked by data or by the engine, never by the AI;
// the AI only explains a finished puzzle when asked.
import { Chess } from "./vendor/chess.js";
import { Board } from "./board.js";
import { Engine, winPercent, negate } from "./engine.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sanPt = (san) => san.replace(/[NBRQK]/g, (c) => ({ N: "C", B: "B", R: "T", Q: "D", K: "R" }[c]));
const uciObj = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

export const THEMES = {
  hangingPiece: "Peça pendurada", fork: "Garfo", pin: "Cravada", skewer: "Espeto",
  discoveredAttack: "Ataque descoberto", mateIn1: "Mate em 1", mateIn2: "Mate em 2",
  backRankMate: "Mate do corredor", defensiveMove: "Lance defensivo", trappedPiece: "Peça presa",
  deflection: "Desvio", attraction: "Atração", capturingDefender: "Capturar o defensor",
  sacrifice: "Sacrifício", quietMove: "Lance silencioso", exposedKing: "Rei exposto",
  kingsideAttack: "Ataque ao roque", advancedPawn: "Peão avançado", promotion: "Promoção",
  opening: "Abertura", middlegame: "Meio-jogo", endgame: "Final",
  rookEndgame: "Final de torres", pawnEndgame: "Final de peões",
};
const THEME_CHIPS = ["hangingPiece", "fork", "pin", "skewer", "discoveredAttack", "mateIn1", "mateIn2",
  "backRankMate", "defensiveMove", "trappedPiece", "deflection", "attraction", "capturingDefender",
  "sacrifice", "quietMove", "exposedKing", "advancedPawn", "middlegame", "endgame", "rookEndgame", "pawnEndgame"];

// Classic endgames, each verified with Stockfish: goal "mate" or "promote"
// (win) or "draw" (hold). `user` is the side the player plays.
export const ENDGAMES = [
  { id: "kq", name: "Mate de dama", fen: "8/8/8/3k4/8/8/8/1Q2K3 w - - 0 1", user: "w", goal: "mate", limit: 15,
    tip: "Usa a dama para encurralar o rei numa caixa cada vez mais pequena (a um salto de cavalo dele) e traz o teu rei para ajudar. Cuidado com o afogamento." },
  { id: "krr", name: "Mate com duas torres", fen: "8/8/8/3k4/8/8/8/R3K2R w - - 0 1", user: "w", goal: "mate", limit: 10,
    tip: "A escada: uma torre corta uma fila, a outra dá xeque na fila seguinte, e assim empurram o rei até à borda. Se o rei atacar uma torre, leva-a para o outro lado." },
  { id: "kr", name: "Mate de torre", fen: "8/8/8/3k4/8/8/8/R3K3 w - - 0 1", user: "w", goal: "mate", limit: 25,
    tip: "Corta o rei com a torre, aproxima o teu rei e dá xeque quando os reis estiverem frente a frente. Encolhe a caixa um passo de cada vez." },
  { id: "kp6", name: "Rei na 6.ª fila à frente do peão", fen: "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1", user: "w", goal: "promote", limit: 15,
    tip: "Com o rei na 6.ª fila à frente do peão ganhas sempre. O rei abre caminho primeiro, o peão avança depois." },
  { id: "kpopp", name: "Oposição: ganhar com rei e peão", fen: "8/8/3k4/8/3K4/8/3P4/8 w - - 0 1", user: "w", goal: "promote", limit: 20,
    tip: "Os reis estão frente a frente e és tu a jogar. Usa o peão como lance de espera (d3) para ganhar a oposição e depois avança o rei antes do peão." },
  { id: "kpopp2", name: "Oposição: o adversário joga primeiro", fen: "8/8/8/3k4/8/3K4/3P4/8 b - - 0 1", user: "w", goal: "promote", limit: 20,
    tip: "O adversário joga primeiro. Sempre que o rei dele se mexer, mantém a oposição ou ocupa uma casa-chave à frente do peão." },
  { id: "square", name: "Regra do quadrado", fen: "7k/8/8/p7/8/8/8/5K2 w - - 0 1", user: "w", goal: "draw", limit: 12,
    tip: "Imagina o quadrado que vai do peão até à casa de promoção. Se o teu rei entrar nesse quadrado, apanha o peão." },
  { id: "kpdef", name: "Defender rei contra rei e peão", fen: "8/8/8/4k3/8/8/4P3/4K3 b - - 0 1", user: "b", goal: "draw", limit: 15,
    tip: "Com as pretas, mantém o rei à frente do peão e, quando o rei branco se aproximar, toma a oposição. Recua sempre para a casa diretamente em frente do peão." },
  { id: "lucena", name: "Lucena: construir a ponte", fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1", user: "w", goal: "promote", limit: 25,
    tip: "Primeiro afasta o rei preto com um xeque (Td1+). Depois leva a torre para a 4.ª fila, sai com o rei da frente do peão e usa a torre para tapar os xeques: é a ponte." },
  { id: "philidor", name: "Philidor: defesa da 3.ª fila", fen: "4k3/8/8/3KP3/8/8/7R/r7 b - - 0 1", user: "b", goal: "draw", limit: 20,
    tip: "Com as pretas, põe a torre na tua 3.ª fila (Ta6) e não saias de lá enquanto o peão não avançar. Quando o peão chegar à 6.ª, vai dar xeques por trás." },
];

const STORE_KEY = "chess-coach-training";
const HISTORY_KEY = "chess-coach-history";

function loadStore() {
  let data = {};
  try { data = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch { /* storage unavailable */ }
  return {
    puzzle: { rating: 1000, done: [], themes: {}, review: {}, ratings: [], ...data.puzzle },
    openings: { ...data.openings },
    endgames: { ...data.endgames },
    mistakes: { ...data.mistakes }, // id -> {due, step}
    daily: { last: null, streak: 0, ...data.daily },
  };
}

// ------------------------------------------------------------ spaced repetition

const DAY = 86400000;
const STEPS = [1, 3, 7, 21]; // days until the next review after each success
const today = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

// Failed (or new) item: back tomorrow. Success on a scheduled item: wait
// longer; after the last step it is learnt and leaves the schedule.
export function schedule(map, id, ok, now = Date.now()) {
  const entry = map[id];
  if (!ok) { map[id] = { due: now + DAY, step: 0 }; return; }
  if (!entry) return;
  const step = entry.step + 1;
  if (step >= STEPS.length) delete map[id];
  else map[id] = { due: now + STEPS[step] * DAY, step };
}
const dueIds = (map, now = Date.now()) => Object.entries(map).filter(([, e]) => e.due <= now).sort((a, b) => a[1].due - b[1].due).map(([id]) => id);

// ------------------------------------------------------------ your own mistakes

const MISTAKES_KEY = "chess-coach-mistakes";
export function loadMistakes() {
  try { return JSON.parse(localStorage.getItem(MISTAKES_KEY) || "[]"); } catch { return []; }
}
// Called by the game when you make a mistake or a blunder: the position
// before it becomes a puzzle whose answer is the engine's move. New ones are
// due at once.
let liveStore = null;
export function addMistake(m) {
  try {
    const list = loadMistakes();
    const id = `${m.fen}|${m.played}`;
    if (list.some((x) => x.id === id)) return;
    list.push({ ...m, id, date: Date.now() });
    localStorage.setItem(MISTAKES_KEY, JSON.stringify(list.slice(-200)));
    // Use the live store when training is running, so its next save keeps this entry.
    const store = liveStore || loadStore();
    store.mistakes[id] = { due: Date.now(), step: -1 };
    saveStore(store);
  } catch { /* storage unavailable */ }
}
function saveStore(store) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* storage unavailable */ }
}
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch { return []; }
}

// ------------------------------------------------------------ recommendation

const KIND_TO_THEME = {
  moved_piece_hangs: "hangingPiece", left_hanging: "hangingPiece", bad_trade: "hangingPiece",
  ignored_threat: "defensiveMove", allows_mate: "mateIn1", better_move: "fork",
};
const KIND_TEXT = {
  moved_piece_hangs: "mexer peças para casas onde ficam penduradas",
  left_hanging: "deixar peças sem defesa", bad_trade: "trocas que perdem material",
  ignored_threat: "não ver as ameaças do adversário", allows_mate: "deixar o rei exposto a mate",
  better_move: "não ver lances melhores (táticas que ficaram por jogar)",
};

// Looks at the last 10 games (and the training results) and returns a short
// diagnosis plus up to three training items, most useful first.
export function recommend(store = loadStore(), history = loadHistory()) {
  const games = history.slice(-10);
  const kinds = {};
  const phases = { opening: 0, middlegame: 0, endgame: 0 };
  const openingColors = { w: 0, b: 0 };
  for (const game of games) {
    const errors = game.errors || (game.kinds || []).map((k) => ({ kinds: [k] }));
    for (const err of errors) {
      for (const k of err.kinds || []) if (KIND_TO_THEME[k]) kinds[k] = (kinds[k] || 0) + 1;
      if (err.phase) phases[err.phase]++;
      if (err.phase === "opening") openingColors[game.color || "w"]++;
    }
  }
  const sortedKinds = Object.entries(kinds).sort((a, b) => b[1] - a[1]);
  const items = [];
  const themesTaken = new Set();
  for (const [kind, n] of sortedKinds) {
    const theme = KIND_TO_THEME[kind];
    if (themesTaken.has(theme)) continue;
    themesTaken.add(theme);
    items.push({ type: "puzzles", theme, title: `Táticas: ${THEMES[theme]}`, why: `Erraste por ${KIND_TEXT[kind]} ${n} ${n === 1 ? "vez" : "vezes"} nas últimas partidas.`, score: n });
  }
  // Puzzle themes the player keeps failing.
  for (const [theme, s] of Object.entries(store.puzzle.themes)) {
    if (s.fail + s.ok >= 4 && s.fail / (s.fail + s.ok) > 0.5 && !themesTaken.has(theme) && THEMES[theme]) {
      themesTaken.add(theme);
      items.push({ type: "puzzles", theme, title: `Táticas: ${THEMES[theme]}`, why: `Falhaste ${s.fail} de ${s.ok + s.fail} puzzles deste tema.`, score: s.fail / 2 });
    }
  }
  if (phases.opening >= 2) {
    const color = openingColors.b > openingColors.w ? "b" : "w";
    items.push({ type: "openings", color, title: `Aberturas com as ${color === "w" ? "brancas" : "pretas"}`, why: `${phases.opening} dos teus erros foram nos primeiros 10 lances.`, score: phases.opening });
  }
  const nextEndgame = ENDGAMES.find((e) => !store.endgames[e.id]?.wins);
  if (nextEndgame && (phases.endgame >= 1 || items.length < 3)) {
    items.push({ type: "endgame", id: nextEndgame.id, title: `Final: ${nextEndgame.name}`, why: phases.endgame ? `${phases.endgame} dos teus erros foram em finais.` : "Os finais básicos são técnica que se aprende uma vez e serve para sempre.", score: phases.endgame || 0.5 });
  }
  if (!items.some((i) => i.type === "puzzles")) {
    items.unshift({ type: "puzzles", theme: "hangingPiece", title: "Táticas: Peça pendurada", why: "O erro mais comum no teu nível: começa por aqui.", score: 1 });
  }
  items.sort((a, b) => b.score - a.score);
  let headline;
  if (!games.length) headline = "Ainda não tenho partidas tuas para analisar. Joga algumas no separador Jogar; entretanto, este é um bom começo:";
  const span = games.length === 1 ? "Na tua última partida" : `Nas tuas últimas ${games.length} partidas`;
  if (!games.length) { /* headline set above */ }
  else if (sortedKinds.length) headline = `${span}, o que mais te custou foi ${KIND_TEXT[sortedKinds[0][0]]}${sortedKinds[1] ? ` e ${KIND_TEXT[sortedKinds[1][0]]}` : ""}. O teu plano de treino:`;
  else headline = `${span} não houve erros graves. Para continuares a subir:`;
  return { headline, items: items.slice(0, 3) };
}

// ------------------------------------------------------------ trainer

export function initTraining({ engineUrl, askCoach, coachAvailable }) {
  const store = loadStore();
  liveStore = store;
  let puzzles = null, openings = null, engine = null;
  let session = null; // current exercise
  let token = 0;

  const board = new Board($("train-board"), {
    onMove: (from, to) => onMove(from, to),
    canDrag: (square) => session?.interactive && session.chess.get(square)?.color === session.chess.turn(),
    legalTargets: (square) => session?.interactive ? session.chess.moves({ square, verbose: true }).map((m) => m.to) : [],
  });

  async function getEngine() {
    if (!engine) { engine = new Engine(engineUrl); await engine.init({ Hash: 16 }); }
    return engine;
  }
  async function loadJson(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.json();
  }

  // ---------- rendering helpers
  function position(chess) {
    const pos = {};
    for (const row of chess.board()) for (const cell of row) if (cell) pos[cell.square] = cell.color + cell.type;
    return pos;
  }
  function showBoard({ animate = true } = {}) {
    const chess = session.chess;
    board.setPosition(position(chess), { animate });
    const last = chess.history({ verbose: true }).at(-1);
    board.setLastMove(last?.from || null, last?.to);
    board.setCheck(chess.inCheck() ? chess.findPiece({ type: "k", color: chess.turn() })[0] : null);
    board.setArrows(session.arrows || []);
    board.setHighlights(session.highlights || []);
    board.setInteractive(Boolean(session.interactive));
  }
  function setFeedback(html, cls = "") {
    const el = $("train-feedback");
    el.className = `train-feedback ${cls}`;
    el.innerHTML = html;
  }
  function setActions(buttons) {
    const el = $("train-actions");
    el.innerHTML = "";
    for (const [label, fn, primary] of buttons) {
      const b = document.createElement("button");
      b.textContent = label;
      if (primary) b.className = "primary";
      b.addEventListener("click", fn);
      el.appendChild(b);
    }
  }
  function openSession(title, subtitle, color) {
    $("train-home").hidden = true;
    $("train-session").hidden = false;
    $("train-title").textContent = title;
    $("train-subtitle").textContent = queue ? `${queue.label} ${queue.index + 1}/${queue.items.length} · ${subtitle}` : subtitle;
    $("train-ai").hidden = true;
    $("train-ai").textContent = "";
    board.setOrientation(color);
    window.scrollTo({ top: 0 });
  }
  function backHome() {
    token++;
    queue = null;
    session = null;
    engine?.stop?.();
    $("train-session").hidden = true;
    $("train-home").hidden = false;
    renderHome();
  }
  async function applyMove(uci, { animateDelay = 0 } = {}) {
    if (animateDelay) await sleep(animateDelay);
    const move = session.chess.move(uciObj(uci));
    session.arrows = [];
    session.highlights = [];
    showBoard();
    return move;
  }
  async function onMove(from, to) {
    if (!session?.interactive) return;
    const piece = session.chess.get(from);
    let promotion = "";
    if (piece?.type === "p" && (to[1] === "8" || to[1] === "1")) {
      promotion = await board.askPromotion(piece.color, to);
      if (!promotion) { showBoard({ animate: false }); return; }
    }
    session.onUserMove(from + to + promotion);
  }

  // ---------- home
  function renderHome() {
    const due = reviewItems();
    const d = store.daily;
    const doneToday = d.last === today();
    $("train-daily").innerHTML = `
      <button id="btn-daily" class="primary">${doneToday ? "✓ Treino do dia feito · fazer outro" : "▶ Treino do dia (~10 min)"}</button>
      <span class="small muted">${d.streak ? `🔥 ${d.streak} ${d.streak === 1 ? "dia" : "dias"} seguidos${doneToday ? "" : " · treina hoje para não perder"}` : "Puzzles do teu plano, revisões, uma abertura e um final."}</span>
      ${due.length ? `<button id="btn-review-due">🔁 Rever hoje: ${due.length} ${due.length === 1 ? "posição" : "posições"} (${due.filter((i) => i.type === "mistake").length} dos teus erros)</button>` : `<span class="small muted">Nada para rever hoje.</span>`}`;
    $("btn-daily").addEventListener("click", () => startQueue("Treino do dia", dailyItems(), true));
    $("btn-review-due")?.addEventListener("click", () => startQueue("Revisão", reviewItems()));
    renderEvolution();
    const rec = recommend(store);
    $("train-headline").textContent = rec.headline;
    const list = $("train-plan");
    list.innerHTML = rec.items.map((item, i) => `
      <li><button data-rec="${i}"><b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.why)}</span></button></li>`).join("");
    list.querySelectorAll("[data-rec]").forEach((b) => b.addEventListener("click", () => startItem(rec.items[Number(b.dataset.rec)])));

    const p = store.puzzle;
    $("train-puzzle-stats").textContent = `O teu rating de puzzles: ${Math.round(p.rating)} · ${p.done.length} resolvidos`;
    $("train-themes").innerHTML = [`<button data-theme="mix" class="chip primary">Mistura</button>`,
      ...THEME_CHIPS.map((t) => {
        const s = p.themes[t];
        const badge = s ? ` <small>${s.ok}/${s.ok + s.fail}</small>` : "";
        return `<button data-theme="${t}" class="chip">${escapeHtml(THEMES[t])}${badge}</button>`;
      })].join("");
    $("train-themes").querySelectorAll("[data-theme]").forEach((b) => b.addEventListener("click", () => startPuzzles(b.dataset.theme)));

    const famList = (color) => (openings || []).filter((f) => f.color === color).map((f) => {
      const s = store.openings[f.id];
      return `<button data-opening="${f.id}" class="chip">${escapeHtml(f.name)}${s ? ` <small>${s.clean}/${s.runs}</small>` : ""}</button>`;
    }).join("");
    $("train-openings-w").innerHTML = openings ? famList("w") : `<span class="muted small">A carregar…</span>`;
    $("train-openings-b").innerHTML = openings ? famList("b") : "";
    document.querySelectorAll("[data-opening]").forEach((b) => b.addEventListener("click", () => startOpening(b.dataset.opening)));

    $("train-endgames").innerHTML = ENDGAMES.map((e) => {
      const s = store.endgames[e.id];
      return `<button data-endgame="${e.id}" class="chip">${s?.wins ? "✓ " : ""}${escapeHtml(e.name)}</button>`;
    }).join("");
    $("train-endgames").querySelectorAll("[data-endgame]").forEach((b) => b.addEventListener("click", () => startEndgame(b.dataset.endgame)));
  }

  function startItem(item) {
    if (item.type === "puzzles") startPuzzles(item.theme);
    if (item.type === "endgame") startEndgame(item.id);
    if (item.type === "openings") {
      const fams = (openings || []).filter((f) => f.color === item.color);
      const least = fams.sort((a, b) => (store.openings[a.id]?.runs || 0) - (store.openings[b.id]?.runs || 0))[0];
      if (least) startOpening(least.id);
    }
  }

  // ---------- puzzles
  function pickPuzzle(theme) {
    const rating = store.puzzle.rating;
    const done = new Set(store.puzzle.done);
    const pool = puzzles.filter((p) => (theme === "mix" || p[4].split(" ").includes(theme)));
    let fresh = pool.filter((p) => !done.has(p[0]));
    if (!fresh.length) { // all done: allow repeats of this theme
      store.puzzle.done = store.puzzle.done.filter((id) => !pool.some((p) => p[0] === id));
      fresh = pool;
    }
    for (const width of [100, 200, 350, 600, 2000]) {
      const near = fresh.filter((p) => Math.abs(p[3] - rating) <= width);
      if (near.length >= 3 || width === 2000) return near[Math.floor(Math.random() * near.length)];
    }
    return null;
  }

  async function startPuzzles(theme, forcedId = null) {
    const my = ++token;
    if (!puzzles) {
      openSession("Táticas", "A carregar puzzles…", "w");
      setFeedback("A carregar puzzles…");
      setActions([["← Menu", backHome]]);
      try { puzzles = await loadJson("data/puzzles.json"); } catch (err) { setFeedback(`Não consegui carregar os puzzles: ${escapeHtml(err.message)}`, "bad"); return; }
      if (my !== token) return;
    }
    const puzzle = (forcedId && puzzles.find((p) => p[0] === forcedId)) || pickPuzzle(theme);
    if (!puzzle) return;
    const [id, fen, movesStr, rating, themes] = puzzle;
    const moves = movesStr.split(" ");
    const chess = new Chess(fen);
    const color = chess.turn() === "w" ? "b" : "w";
    const themeList = themes.split(" ").filter((t) => THEMES[t]);
    openSession(forcedId ? "Revisão: puzzle que falhaste" : theme === "mix" ? "Táticas: mistura" : `Táticas: ${THEMES[theme]}`,
      `Puzzle ${rating} · jogas com as ${color === "w" ? "brancas" : "pretas"}`, color);
    session = { kind: "puzzle", theme, id, fen, moves, rating, themes: themeList, chess, index: 1, failed: false, hints: 0, interactive: false, arrows: [], highlights: [] };
    showBoard({ animate: false });
    setFeedback(`O adversário vai jogar. Depois encontra o melhor lance para as ${color === "w" ? "brancas" : "pretas"}.`);
    puzzleActions();
    await applyMove(moves[0], { animateDelay: 700 });
    if (my !== token) return;
    session.interactive = true;
    showBoard();
    setFeedback(`<b>A tua vez.</b> Procura xeques, capturas e ameaças.`);
    session.onUserMove = (uci) => puzzleMove(uci, my);
  }

  function puzzleActions(done = false) {
    const s = session;
    const buttons = [];
    if (!done) {
      buttons.push(["💡 Pista", () => puzzleHint()]);
      buttons.push(["Ver solução", () => puzzleSolution()]);
    } else {
      buttons.push(nextButton("Próximo puzzle ▶", () => startPuzzles(s.theme)));
      buttons.push(["↺ Repetir", () => replayPuzzle()]);
      if (coachAvailable()) buttons.push(["🤖 Explicar a ideia", () => explainPuzzle()]);
    }
    buttons.push(["← Menu", backHome]);
    setActions(buttons);
  }

  function puzzleHint() {
    const s = session;
    if (!s || s.kind !== "puzzle" || s.index >= s.moves.length) return;
    s.hints++;
    const next = s.moves[s.index];
    if (s.hints === 1) {
      s.highlights = [{ square: next.slice(0, 2), cls: "focus" }];
      setFeedback("Pista: a peça destacada é a que deves mexer.");
    } else {
      s.arrows = [{ from: next.slice(0, 2), to: next.slice(2, 4), color: "best" }];
      setFeedback("Pista: joga o lance da seta.");
    }
    showBoard();
  }

  function recordPuzzle(ok) {
    const s = session;
    if (s.recorded) return;
    s.recorded = true;
    const p = store.puzzle;
    const expected = 1 / (1 + 10 ** ((s.rating - p.rating) / 400));
    if (!(ok && s.hints)) p.rating = Math.max(400, p.rating + 32 * ((ok ? 1 : 0) - expected));
    p.done = [...p.done.filter((id) => id !== s.id), s.id].slice(-3000);
    schedule(p.review, s.id, ok && !s.hints);
    p.ratings = [...p.ratings, [Date.now(), Math.round(p.rating)]].slice(-300);
    for (const t of s.themes) {
      p.themes[t] ??= { ok: 0, fail: 0 };
      p.themes[t][ok ? "ok" : "fail"]++;
    }
    saveStore(store);
  }

  async function puzzleMove(uci, my) {
    const s = session;
    const expected = s.moves[s.index];
    const isLast = s.index === s.moves.length - 1;
    let correct = uci === expected;
    if (!correct && isLast) { // any mate in one is accepted on the last move
      const test = new Chess(s.chess.fen());
      try { test.move(uciObj(uci)); correct = test.isCheckmate(); } catch { correct = false; }
    }
    if (!correct) {
      s.failed = true;
      recordPuzzle(false);
      showBoard({ animate: false });
      let san = uci;
      try { san = sanPt(new Chess(s.chess.fen()).move(uciObj(uci)).san); } catch { /* illegal */ }
      setFeedback(`<b>${escapeHtml(san)} não resolve.</b> Tenta outra vez, pede uma pista ou vê a solução.`, "bad");
      return;
    }
    s.interactive = false;
    await applyMove(uci);
    s.index++;
    if (s.index >= s.moves.length) return puzzleSolved();
    setFeedback("✓ Certo! Continua…", "good");
    await applyMove(s.moves[s.index], { animateDelay: 500 });
    if (my !== token) return;
    s.index++;
    s.interactive = true;
    showBoard();
  }

  function puzzleSolved() {
    const s = session;
    recordPuzzle(!s.failed);
    s.interactive = false;
    showBoard();
    const themes = s.themes.map((t) => THEMES[t]).join(", ");
    setFeedback(`${s.failed ? "Resolvido, mas à segunda." : s.hints ? "Resolvido com pista." : "<b>✓ Resolvido!</b>"} Temas: ${escapeHtml(themes)}.<br><span class="small muted">Rating de puzzles: ${Math.round(store.puzzle.rating)}</span>`, s.failed ? "" : "good");
    puzzleActions(true);
  }

  async function puzzleSolution() {
    const s = session;
    if (!s || s.kind !== "puzzle") return;
    const my = token;
    s.failed = true;
    recordPuzzle(false);
    s.interactive = false;
    setFeedback("Solução:");
    const sans = [];
    while (s.index < s.moves.length) {
      const m = await applyMove(s.moves[s.index], { animateDelay: 700 });
      if (my !== token) return;
      sans.push(sanPt(m.san));
      s.index++;
      setFeedback(`Solução: ${escapeHtml(sans.join(" "))}`);
    }
    puzzleSolved();
  }

  async function replayPuzzle() {
    const s = session;
    const my = ++token;
    s.chess = new Chess(s.fen);
    s.index = 1;
    s.interactive = false;
    showBoard({ animate: false });
    puzzleActions();
    await applyMove(s.moves[0], { animateDelay: 500 });
    if (my !== token) return;
    s.interactive = true;
    showBoard();
    setFeedback("Outra vez, agora sem pressa.");
    s.onUserMove = (uci) => puzzleMove(uci, my);
  }

  async function explainPuzzle() {
    const s = session;
    const chess = new Chess(s.fen);
    const line = s.moves.map((m) => sanPt(chess.move(uciObj(m)).san));
    const el = $("train-ai");
    el.hidden = false;
    el.textContent = "🤖 A pensar…";
    try {
      const text = await askCoach("puzzle", {
        fen: s.fen, themes: s.themes.map((t) => THEMES[t]), line,
        color: chess.turn() === "w" ? "b" : "w",
      }, (partial) => { el.textContent = partial; });
      el.textContent = text;
    } catch (err) {
      el.textContent = `Não consegui obter a explicação: ${err.message}`;
    }
  }

  // ---------- openings
  async function startOpening(id) {
    const my = ++token;
    const family = openings?.find((f) => f.id === id);
    if (!family) return;
    const chess = new Chess();
    openSession(`Abertura: ${family.name}`, `Jogas com as ${family.color === "w" ? "brancas" : "pretas"} · ${family.lines} linhas teóricas`, family.color);
    session = { kind: "opening", family, chess, node: family.tree, path: [], name: "", errors: 0, interactive: false, arrows: [], highlights: [] };
    showBoard({ animate: false });
    setFeedback(`Joga os lances teóricos da ${escapeHtml(family.name)}. Eu faço os lances do adversário, variando as respostas.`);
    setActions([["💡 Mostrar lance", () => openingHint()], ["← Menu", backHome]]);
    session.onUserMove = (uci) => openingMove(uci, my);
    openingStep(my);
  }

  function weightOf(family, path) {
    const errors = store.openings[family.id]?.errors || {};
    const prefix = path.join(" ");
    let sum = 0;
    for (const [key, n] of Object.entries(errors)) if (key.startsWith(prefix)) sum += n;
    return 1 + 2 * sum;
  }

  async function openingStep(my) {
    const s = session;
    const children = Object.entries(s.node.c);
    if (!children.length) return openingDone();
    if (s.chess.turn() !== s.family.color) {
      s.interactive = false;
      const weights = children.map(([uci]) => weightOf(s.family, [...s.path, uci]));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      const [uci, [, child]] = children.find((_, i) => (r -= weights[i]) < 0) || children[0];
      await applyMove(uci, { animateDelay: 500 });
      if (my !== token) return;
      s.path.push(uci);
      s.node = child;
      if (child.n) s.name = child.n;
      return openingStep(my);
    }
    s.interactive = true;
    showBoard();
    setFeedback(`${s.name ? `<b>${escapeHtml(s.name)}</b><br>` : ""}A tua vez: qual é o lance teórico?`);
  }

  function openingHint() {
    const s = session;
    if (s?.kind !== "opening" || !s.interactive) return;
    s.arrows = Object.keys(s.node.c).map((uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color: "best" }));
    s.hinted = true;
    showBoard();
  }

  function recordOpeningError(s) {
    const st = (store.openings[s.family.id] ??= { runs: 0, clean: 0, errors: {} });
    const key = s.path.join(" ");
    st.errors[key] = (st.errors[key] || 0) + 1;
    saveStore(store);
  }

  async function openingMove(uci, my) {
    const s = session;
    const entry = s.node.c[uci];
    if (!entry) {
      s.errors++;
      recordOpeningError(s);
      const book = Object.values(s.node.c).map(([san]) => sanPt(san));
      s.arrows = Object.keys(s.node.c).map((u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), color: "best" }));
      showBoard({ animate: false });
      setFeedback(`<b>Fora da teoria.</b> Aqui joga-se ${escapeHtml(book.join(" ou "))}. Joga o lance da seta para continuar.`, "bad");
      return;
    }
    s.hinted = false;
    s.interactive = false;
    await applyMove(uci);
    s.path.push(uci);
    s.node = entry[1];
    if (entry[1].n) s.name = entry[1].n;
    setFeedback(`✓ ${escapeHtml(sanPt(entry[0]))}${s.name ? ` · ${escapeHtml(s.name)}` : ""}`, "good");
    openingStep(my);
  }

  function openingDone() {
    const s = session;
    s.interactive = false;
    const st = (store.openings[s.family.id] ??= { runs: 0, clean: 0, errors: {} });
    st.runs++;
    if (!s.errors) {
      st.clean++;
      // A clean run of a line halves its stored errors: spaced repetition light.
      const key = s.path.join(" ");
      for (const k of Object.keys(st.errors)) if (key.startsWith(k)) { st.errors[k] = Math.floor(st.errors[k] / 2); if (!st.errors[k]) delete st.errors[k]; }
    }
    saveStore(store);
    showBoard();
    const chess = new Chess();
    const sans = s.path.map((u) => sanPt(chess.move(uciObj(u)).san));
    const numbered = sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(" ");
    setFeedback(`${s.errors ? `Linha completa com ${s.errors} ${s.errors === 1 ? "erro" : "erros"}.` : "<b>✓ Linha completa sem erros!</b>"}<br>${escapeHtml(s.name || s.family.name)}<br><span class="small">${escapeHtml(numbered)}</span>`, s.errors ? "" : "good");
    setActions([nextButton("Outra linha ▶", () => startOpening(s.family.id)), ["← Menu", backHome]]);
  }

  // ---------- endgames
  async function startEndgame(id) {
    const my = ++token;
    const eg = ENDGAMES.find((e) => e.id === id);
    const chess = new Chess(eg.fen);
    const goalText = { mate: `Dá mate em menos de ${eg.limit} lances.`, promote: `Promove o peão e mantém a vitória (até ${eg.limit} lances).`, draw: `Segura o empate durante ${eg.limit} lances.` }[eg.goal];
    openSession(`Final: ${eg.name}`, goalText, eg.user);
    session = { kind: "endgame", eg, chess, userMoves: 0, interactive: false, arrows: [], highlights: [] };
    showBoard({ animate: false });
    setFeedback(`${escapeHtml(eg.tip)}<br><span class="small muted">O adversário é o Stockfish no máximo.</span>`);
    setActions([["💡 Pista", () => endgameHint()], ["↺ Recomeçar", () => startEndgame(id)], ["← Menu", backHome]]);
    session.onUserMove = (uci) => endgameMove(uci, my);
    await getEngine();
    if (my !== token) return;
    await engine.newGame();
    if (chess.turn() !== eg.user) await engineReply(my);
    if (my !== token) return;
    session.interactive = true;
    showBoard();
  }

  async function engineReply(my) {
    const s = session;
    s.interactive = false;
    setThinking(true);
    const result = await engine.search(s.chess.fen(), { movetime: 600 });
    setThinking(false);
    if (my !== token || !result?.bestmove) return;
    await applyMove(result.bestmove);
  }

  function setThinking(on) { $("train-thinking").hidden = !on; }

  async function endgameHint() {
    const s = session;
    if (s?.kind !== "endgame" || !s.interactive) return;
    const my = token;
    setThinking(true);
    const result = await (await getEngine()).search(s.chess.fen(), { movetime: 800 });
    setThinking(false);
    if (my !== token || !result?.bestmove) return;
    const b = result.bestmove;
    s.arrows = [{ from: b.slice(0, 2), to: b.slice(2, 4), color: "best" }];
    s.hinted = true;
    showBoard();
  }

  // Score of the position for the player, from a quick engine search.
  async function userScore() {
    const s = session;
    const result = await engine.search(s.chess.fen(), { movetime: 300 });
    const score = result?.lines?.[0]?.score;
    if (!score) return null;
    const own = s.chess.turn() === s.eg.user;
    if (score.mate !== undefined) return own === (score.mate > 0) ? 10000 : -10000;
    return own ? score.cp : -score.cp;
  }

  async function endgameMove(uci, my) {
    const s = session;
    const eg = s.eg;
    s.interactive = false;
    const before = s.chess.fen();
    const move = await applyMove(uci);
    s.userMoves++;
    const c = s.chess;
    const end = (ok, text) => {
      s.interactive = false;
      const st = (store.endgames[eg.id] ??= { tries: 0, wins: 0 });
      st.tries++;
      if (ok) st.wins++;
      saveStore(store);
      showBoard();
      setFeedback(text, ok ? "good" : "bad");
      setActions([...(queue ? [nextButton("", null)] : []), [ok ? "Outra vez ↺" : "Tentar outra vez ↺", () => startEndgame(eg.id), !queue], ...(!ok ? [["Ver como se faz", () => showEngineLine(before)]] : []), ["← Menu", backHome]]);
    };
    if (eg.goal === "mate" && c.isCheckmate()) return end(true, `<b>✓ Xeque-mate em ${s.userMoves} lances!</b>`);
    if (c.isStalemate()) return end(eg.goal === "draw", eg.goal === "draw" ? "<b>✓ Empate por afogamento.</b>" : "<b>Afogamento!</b> O rei adversário ficou sem lances e não está em xeque: é empate. Deixa-lhe sempre uma casa livre.");
    if (c.isDraw()) return end(eg.goal === "draw", eg.goal === "draw" ? "<b>✓ Empate seguro!</b>" : "<b>Empate.</b> A vitória escapou-se.");
    const score = await userScore();
    if (my !== token) return;
    if (eg.goal === "promote" && move.promotion && score !== null && score > 300) return end(true, `<b>✓ Peão promovido e vitória garantida!</b>`);
    if (eg.goal !== "draw" && score !== null && score < 150) return end(false, "<b>A vitória escapou-se.</b> Depois deste lance o motor já não vê vitória.");
    if (eg.goal === "draw" && score !== null && score < -250) return end(false, "<b>Este lance perde.</b> O motor já encontra uma vitória para o adversário.");
    if (s.userMoves >= eg.limit) {
      return eg.goal === "draw" ? end(true, `<b>✓ Seguraste o empate durante ${eg.limit} lances!</b>`) : end(false, `<b>Acabaram os ${eg.limit} lances.</b> Ainda ganhas, mas tens de ser mais direto.`);
    }
    await engineReply(my);
    if (my !== token) return;
    if (c.isCheckmate()) return end(false, "<b>Levaste mate.</b>");
    if (c.isDraw()) return end(eg.goal === "draw", eg.goal === "draw" ? "<b>✓ Empate seguro!</b>" : "<b>Empate.</b> A vitória escapou-se.");
    s.interactive = true;
    showBoard();
    setFeedback(`Lance ${s.userMoves} de ${eg.limit}. ${s.hinted ? "" : "Continua."}`);
    s.hinted = false;
  }

  async function showEngineLine(fen) {
    const my = ++token;
    setThinking(true);
    const result = await (await getEngine()).search(fen, { movetime: 1500 });
    setThinking(false);
    if (my !== token || !result?.lines?.[0]) return;
    const s = session;
    s.chess = new Chess(fen);
    showBoard({ animate: false });
    const sans = [];
    for (const uci of result.lines[0].pv.slice(0, 10)) {
      const m = await applyMove(uci, { animateDelay: 800 });
      if (my !== token) return;
      sans.push(sanPt(m.san));
      setFeedback(`O motor, a partir da posição antes do teu último lance: ${escapeHtml(sans.join(" "))}`);
    }
  }

  // ---------- queues: today's review and the daily training
  let queue = null; // {label, items, index, daily}

  function nextButton(label, fallback) {
    if (queue) return [queue.index + 1 < queue.items.length ? "Próximo ▶" : "Terminar ✓", advance, true];
    return [label, fallback, true];
  }
  function runItem(item) {
    if (item.type === "puzzle") startPuzzles(item.theme, item.id);
    else if (item.type === "mistake") startMistake(item.id);
    else if (item.type === "opening") startOpening(item.id);
    else if (item.type === "endgame") startEndgame(item.id);
  }
  function startQueue(label, items, daily = false) {
    if (!items.length) return;
    queue = { label, items, index: 0, daily };
    runItem(items[0]);
  }
  function advance() {
    if (!queue) return;
    queue.index++;
    if (queue.index < queue.items.length) return runItem(queue.items[queue.index]);
    const finished = queue;
    queue = null;
    let text = `<b>✓ ${escapeHtml(finished.label)} concluído!</b>`;
    if (finished.daily) {
      const d = store.daily;
      const t = today(), y = today(Date.now() - DAY);
      if (d.last !== t) d.streak = d.last === y ? d.streak + 1 : 1;
      d.last = t;
      saveStore(store);
      text += ` 🔥 ${d.streak} ${d.streak === 1 ? "dia" : "dias"} seguidos.`;
    }
    session.interactive = false;
    showBoard();
    setFeedback(text, "good");
    setActions([["← Menu", backHome, true]]);
  }

  function reviewItems() {
    const mistakes = loadMistakes();
    const known = new Set(mistakes.map((m) => m.id));
    for (const id of Object.keys(store.mistakes)) if (!known.has(id)) delete store.mistakes[id];
    return [
      ...dueIds(store.mistakes).map((id) => ({ type: "mistake", id })),
      ...dueIds(store.puzzle.review).map((id) => ({ type: "puzzle", theme: "mix", id })),
    ];
  }

  function dailyItems() {
    const rec = recommend(store);
    const themes = rec.items.filter((i) => i.type === "puzzles").map((i) => i.theme);
    while (themes.length < 2) themes.push("mix");
    const items = reviewItems().slice(0, 3);
    for (let i = 0; i < 5; i++) items.push({ type: "puzzle", theme: themes[i < 3 ? 0 : 1] });
    const recOpening = rec.items.find((i) => i.type === "openings");
    const fams = (openings || []).filter((f) => !recOpening || f.color === recOpening.color);
    if (fams.length) {
      const least = [...fams].sort((a, b) => (store.openings[a.id]?.runs || 0) - (store.openings[b.id]?.runs || 0))[0];
      items.push({ type: "opening", id: least.id });
    }
    const eg = rec.items.find((i) => i.type === "endgame")?.id || ENDGAMES.find((e) => !store.endgames[e.id]?.wins)?.id || ENDGAMES[Math.floor(Math.random() * ENDGAMES.length)].id;
    items.push({ type: "endgame", id: eg });
    return items;
  }

  // A position from your own games: find the move you missed.
  async function startMistake(id) {
    const my = ++token;
    const m = loadMistakes().find((x) => x.id === id);
    if (!m) return advance();
    const chess = new Chess(m.fen);
    const color = chess.turn();
    const when = new Date(m.date).toLocaleDateString("pt-PT", { day: "numeric", month: "short" });
    openSession("O teu erro", `De uma partida tua (${when}) · jogas com as ${color === "w" ? "brancas" : "pretas"}`, color);
    session = { kind: "mistake", m, chess, interactive: true, arrows: [], highlights: [], failed: false };
    showBoard({ animate: false });
    setFeedback(`Nesta posição cometeste um${m.cls === "blunder" ? " erro grave" : " erro"}. Encontra o lance certo.`);
    setActions([["💡 Pista", () => { session.highlights = [{ square: m.best.slice(0, 2), cls: "focus" }]; showBoard(); }], ["Ver solução", () => mistakeDone(false, true)], ["← Menu", backHome]]);
    session.onUserMove = (uci) => mistakeMove(uci, my);
  }

  async function mistakeMove(uci, my) {
    const s = session;
    const m = s.m;
    s.interactive = false;
    if (uci === m.best) return mistakeDone(true);
    if (uci === m.played) {
      s.failed = true;
      setFeedback(`<b>Foi isso que jogaste na partida.</b> ${escapeHtml(m.text || "")} Tenta outra vez.`, "bad");
      s.interactive = true;
      showBoard({ animate: false });
      return;
    }
    // Another move may be just as good: let the engine judge it.
    setFeedback("A verificar com o motor…");
    setThinking(true);
    const eng = await getEngine();
    const before = await eng.search(m.fen, { movetime: 700 });
    const after = new Chess(m.fen);
    after.move(uciObj(uci));
    const res = await eng.search(after.fen(), { movetime: 700 });
    setThinking(false);
    if (my !== token) return;
    const best = winPercent(before?.lines?.[0]?.score);
    const got = winPercent(negate(res?.lines?.[0]?.score));
    if (best - got < 5) return mistakeDone(true, false, uci);
    s.failed = true;
    s.interactive = true;
    showBoard({ animate: false });
    setFeedback(`<b>Não é o melhor:</b> com esse lance as tuas hipóteses descem de ${Math.round(best)}% para ${Math.round(got)}%. Tenta outra vez.`, "bad");
  }

  async function mistakeDone(ok, gaveUp = false, altUci = null) {
    const s = session;
    const m = s.m;
    const solved = ok && !s.failed;
    schedule(store.mistakes, m.id, solved);
    saveStore(store);
    s.interactive = false;
    await applyMove(altUci || m.best);
    s.arrows = [{ from: m.played.slice(0, 2), to: m.played.slice(2, 4), color: "bad" }];
    showBoard();
    const head = gaveUp ? "Solução:" : altUci ? "<b>✓ Também serve!</b> O motor preferia" : solved ? "<b>✓ Encontraste!</b>" : "Certo, à segunda:";
    setFeedback(`${head} <b>${escapeHtml(m.bestSan)}</b>. Na partida jogaste ${escapeHtml(m.playedSan)} (seta vermelha). ${escapeHtml(m.text || "")}`, solved ? "good" : "");
    setActions([nextButton("Rever outro ▶", () => startQueue("Revisão", reviewItems())), ["← Menu", backHome]]);
  }

  // ---------- evolution charts
  function sparkline(values, { w = 300, h = 70, color = "var(--accent)", min, max, bars = false } = {}) {
    if (values.length < 2 && !bars) return `<p class="small muted">Ainda há poucos dados.</p>`;
    const lo = min ?? Math.min(...values), hi = max ?? Math.max(...values);
    const span = hi - lo || 1;
    const x = (i) => 4 + (w - 8) * (values.length === 1 ? 0.5 : i / (values.length - 1));
    const y = (v) => 6 + (h - 12) * (1 - (v - lo) / span);
    if (bars) {
      const bw = Math.max(3, (w - 8) / values.length - 3);
      return `<svg viewBox="0 0 ${w} ${h}" class="spark">${values.map((v, i) => `<rect x="${(4 + i * (w - 8) / values.length).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(h - 6 - y(v)).toFixed(1)}" fill="${v ? color : "var(--border)"}" rx="2"/>`).join("")}</svg>`;
    }
    return `<svg viewBox="0 0 ${w} ${h}" class="spark"><polyline points="${values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
  }

  function renderEvolution() {
    const ratings = store.puzzle.ratings.map(([, r]) => r);
    const games = loadHistory().slice(-20);
    const errors = games.map((g) => (g.counts?.blunder || 0) + (g.counts?.mistake || 0));
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const half = Math.floor(errors.length / 2);
    const trend = errors.length >= 6 ? avg(errors.slice(half)) - avg(errors.slice(0, half)) : null;
    $("train-evolution").innerHTML = `
      <div class="evo">
        <div><b>Rating de puzzles</b> <span class="small muted">${ratings.length ? `${ratings[0]} → ${ratings.at(-1)}` : ""}</span>${sparkline([1000, ...ratings])}</div>
        <div><b>Erros graves por partida</b> <span class="small muted">${trend === null ? "últimas partidas" : trend < 0 ? "a descer, boa!" : trend > 0 ? "a subir: mais treino tático" : "estável"}</span>${errors.length ? sparkline(errors, { bars: true, min: 0, color: "var(--mistake)" }) : `<p class="small muted">Joga partidas para veres a evolução.</p>`}</div>
      </div>`;
  }

  // ---------- entry
  window.chessTrain = { get session() { return session; }, store }; // handy for debugging
  let loadedOpenings = false;
  return {
    async show() {
      if (!loadedOpenings) {
        loadedOpenings = true;
        loadJson("data/openings.json").then((data) => { openings = data; if (!session) renderHome(); })
          .catch((err) => { $("train-openings-w").textContent = `Não consegui carregar as aberturas: ${err.message}`; });
      }
      if (!session) renderHome();
    },
    hide() { /* keep the session so the player can come back to it */ },
  };
}
