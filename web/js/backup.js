// Export and import of the player's history, to move it between devices or
// from the claude.ai artifact to the installed app (each keeps its own
// localStorage). Importing merges: nothing already here is lost, and importing
// the same copy twice changes nothing. Settings are left out on purpose, since
// they include the AI coach's access code.

const APP = "treinador-de-xadrez";
const KEYS = {
  history: "chess-coach-history",
  mistakes: "chess-coach-mistakes",
  training: "chess-coach-training",
  explanations: "chess-coach-explanations",
};
const NOTICE_KEY = "chess-coach-import-notice";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const object = (v) => (isObject(v) ? v : {});

// Counters: the higher one wins at every level, so repeating an import is harmless.
function mergeCounters(a, b) {
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) {
    if (key === "__proto__") continue;
    if (isObject(value)) out[key] = mergeCounters(object(out[key]), value);
    else if (typeof value === "number") out[key] = Math.max(value, typeof out[key] === "number" ? out[key] : value);
  }
  return out;
}

// Items of both lists, one per key (the local one wins), oldest first.
function mergeBy(local, incoming, keyOf, timeOf, limit) {
  const map = new Map();
  for (const item of [...incoming, ...local]) map.set(keyOf(item), item);
  return [...map.values()].sort((a, b) => timeOf(a) - timeOf(b)).slice(-limit);
}

const validSchedule = (map) => Object.fromEntries(Object.entries(object(map))
  .filter(([, e]) => Number.isFinite(e?.due) && Number.isFinite(e?.step)));

function mergeTraining(local, incoming) {
  const a = object(local), b = object(incoming);
  const pa = object(a.puzzle), pb = object(b.puzzle);
  const ratings = (p) => list(p.ratings).filter((r) => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite));
  // The rating comes from the side with more puzzles solved: a fresh install
  // that played two puzzles says less than months of training.
  const rated = [pa, pb].filter((p) => Number.isFinite(p.rating)).sort((x, y) => ratings(y).length - ratings(x).length)[0];
  const da = object(a.daily), db = object(b.daily);
  const time = (d) => { const [y, m, day] = String(d.last || "").split("-").map(Number); return y ? new Date(y, m - 1, day).getTime() : 0; };
  const daily = time(da) === time(db) ? { ...db, ...da, streak: Math.max(da.streak || 0, db.streak || 0) } : time(da) > time(db) ? da : db;
  return {
    puzzle: {
      rating: rated ? rated.rating : 1000,
      done: [...new Set([...list(pb.done), ...list(pa.done)])].filter((id) => typeof id === "string").slice(-3000),
      themes: mergeCounters(object(pa.themes), object(pb.themes)),
      review: { ...validSchedule(pb.review), ...validSchedule(pa.review) },
      ratings: mergeBy(ratings(pa), ratings(pb), (r) => r[0], (r) => r[0], 300),
    },
    openings: mergeCounters(object(a.openings), object(b.openings)),
    endgames: mergeCounters(object(a.endgames), object(b.endgames)),
    mistakes: { ...validSchedule(b.mistakes), ...validSchedule(a.mistakes) },
    daily: { last: typeof daily.last === "string" ? daily.last : null, streak: Number(daily.streak) || 0 },
  };
}

export function mergeData(local, incoming) {
  const games = (v) => list(v).filter((g) => isObject(g) && Number.isFinite(g.date));
  const mistakes = (v) => list(v).filter((m) => isObject(m) && typeof m.id === "string" && typeof m.fen === "string");
  const texts = (v) => Object.entries(object(v)).filter(([, t]) => typeof t === "string");
  return {
    history: mergeBy(games(local.history), games(incoming.history), (g) => g.date, (g) => g.date, 30),
    mistakes: mergeBy(mistakes(local.mistakes), mistakes(incoming.mistakes), (m) => m.id, (m) => m.date || 0, 200),
    training: mergeTraining(local.training, incoming.training),
    explanations: Object.fromEntries([...new Map([...texts(incoming.explanations), ...texts(local.explanations)])].slice(-300)),
  };
}

export function parseBackup(text) {
  let parsed = null;
  try { parsed = JSON.parse(text.trim()); } catch { /* reported below */ }
  if (!isObject(parsed) || parsed.app !== APP || !isObject(parsed.data)) {
    throw new Error("Isto não é uma cópia do Treinador de Xadrez, ou o texto ficou cortado.");
  }
  if (parsed.version !== 1) throw new Error("Esta cópia é de uma versão mais recente da app. Atualiza a app primeiro.");
  return parsed.data;
}

function readAll() {
  return Object.fromEntries(Object.entries(KEYS).map(([name, key]) => {
    try { return [name, JSON.parse(localStorage.getItem(key))]; } catch { return [name, null]; }
  }));
}

function writeAll(data) {
  const before = Object.values(KEYS).map((key) => [key, localStorage.getItem(key)]);
  try {
    for (const [name, key] of Object.entries(KEYS)) localStorage.setItem(key, JSON.stringify(data[name]));
  } catch {
    for (const [key, value] of before) { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); }
    throw new Error("Não há espaço para guardar o histórico neste browser. Nada foi alterado.");
  }
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function describe(data) {
  return [
    count(list(data.history).length, "partida", "partidas"),
    count(list(data.mistakes).length, "erro guardado", "erros guardados"),
    count(list(data.training?.puzzle?.done).length, "puzzle feito", "puzzles feitos"),
  ].join(", ");
}

// Returns true right after an import, when the result is worth showing.
export function initBackup() {
  const $ = (id) => document.getElementById(id);
  const say = (text, bad = false) => { $("backup-msg").textContent = text; $("backup-msg").classList.toggle("bad", bad); };
  const exportText = () => JSON.stringify({ app: APP, version: 1, exported: new Date().toISOString(), data: readAll() });
  const nothingYet = () => {
    const d = readAll();
    if (list(d.history).length || list(d.mistakes).length || d.training) return false;
    say("Ainda não há histórico para exportar aqui.", true);
    return true;
  };

  $("btn-backup-copy").addEventListener("click", async () => {
    if (nothingYet()) return;
    const text = exportText();
    try {
      await navigator.clipboard.writeText(text);
      say(`Copiado: ${describe(readAll())}. Agora abre a outra app e cola em “Importar”.`);
    } catch {
      $("backup-text").value = text;
      $("backup-text").focus();
      $("backup-text").select();
      say("Não consegui copiar sozinho. O texto está selecionado na caixa: copia-o à mão.", true);
    }
  });

  // claude.ai blocks downloads started by a page; there, copying is the way.
  $("btn-backup-file").hidden = Boolean(window.claude);
  $("btn-backup-file").addEventListener("click", async () => {
    if (nothingYet()) return;
    const name = `xadrez-historico-${new Date().toLocaleDateString("sv")}.json`;
    const file = new File([exportText()], name, { type: "application/json" });
    // Installed iPhone apps handle the share sheet better than downloads.
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === "AbortError") return; }
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    say(`Ficheiro guardado: ${name}`);
  });

  function importText(text) {
    try {
      const merged = mergeData(readAll(), parseBackup(text));
      writeAll(merged);
      try {
        sessionStorage.setItem(NOTICE_KEY, `✓ Importado. Tens agora ${describe(merged)}.`);
      } catch { /* only the notice is lost */ }
      // The training tab keeps its data in memory: reload before it saves over this.
      location.reload();
    } catch (err) {
      say(err.message, true);
    }
  }
  $("btn-backup-import").addEventListener("click", () => {
    const text = $("backup-text").value;
    if (text.trim()) importText(text);
    else say("Cola primeiro na caixa o texto que copiaste.", true);
  });
  $("backup-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) importText(await file.text());
  });

  try {
    const notice = sessionStorage.getItem(NOTICE_KEY);
    if (notice) {
      sessionStorage.removeItem(NOTICE_KEY);
      say(notice);
      return true;
    }
  } catch { /* storage unavailable */ }
  return false;
}
