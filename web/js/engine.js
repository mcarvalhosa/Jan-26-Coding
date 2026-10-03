// UCI wrapper around a Stockfish Web Worker.
//
// Searches are serialised: starting a new search stops the running one
// (it resolves with whatever it found so far) and cancels any search that
// was queued but not started yet (those resolve with null).

export function parseInfo(line) {
  if (!line.startsWith("info ") || !line.includes(" pv ")) return null;
  if (line.includes(" lowerbound") || line.includes(" upperbound")) return null;
  const tokens = line.split(" ");
  const info = { depth: 0, multipv: 1, score: null, pv: [] };
  for (let i = 1; i < tokens.length; i++) {
    switch (tokens[i]) {
      case "depth": info.depth = Number(tokens[++i]); break;
      case "multipv": info.multipv = Number(tokens[++i]); break;
      case "score": {
        const kind = tokens[++i];
        const value = Number(tokens[++i]);
        info.score = kind === "mate" ? { mate: value } : { cp: value };
        break;
      }
      case "pv": info.pv = tokens.slice(i + 1); i = tokens.length; break;
    }
  }
  return info.score ? info : null;
}

// Flip a score to the other side's point of view.
export function negate(score) {
  if (!score) return score;
  return score.mate !== undefined ? { mate: -score.mate } : { cp: -score.cp };
}

// Expected score (0-100) for the side the score belongs to.
export function winPercent(score) {
  if (!score) return 50;
  if (score.mate !== undefined) return score.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, score.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function formatScore(score) {
  if (!score) return "…";
  if (score.mate !== undefined) return `M${score.mate}`;
  const pawns = score.cp / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

export class Engine {
  constructor(url) {
    this.worker = new Worker(url);
    this.worker.onmessage = (event) => this._onLine(String(event.data));
    this.worker.onerror = (event) => console.error("Stockfish worker error", event);
    this.waiters = [];
    this.job = null;
    this.chain = Promise.resolve();
    this.nextId = 0;
    this.cancelBefore = 0;
  }

  send(command) {
    this.worker.postMessage(command);
  }

  _waitFor(prefix) {
    return new Promise((resolve) => this.waiters.push({ prefix, resolve }));
  }

  _onLine(line) {
    this.waiters = this.waiters.filter((w) => {
      if (line.startsWith(w.prefix)) { w.resolve(line); return false; }
      return true;
    });
    const job = this.job;
    if (!job) return;
    const info = parseInfo(line);
    if (info) {
      job.lines[info.multipv - 1] = info;
      job.depth = Math.max(job.depth, info.depth);
      if (info.multipv === 1 && job.onInfo) job.onInfo(this._snapshot(job));
    } else if (line.startsWith("bestmove")) {
      const best = line.split(" ")[1];
      job.resolve({ ...this._snapshot(job), bestmove: best && best !== "(none)" ? best : null });
    }
  }

  _snapshot(job) {
    // While a new depth is being searched, line 1 may already be the move
    // that is still listed as line 2 from the previous depth: keep one.
    const seen = new Set();
    const lines = job.lines.filter((line) => {
      if (!line || seen.has(line.pv[0])) return false;
      seen.add(line.pv[0]);
      return true;
    });
    return { fen: job.fen, depth: job.depth, lines };
  }

  _enqueue(task) {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => {});
    return run;
  }

  async init(options = {}) {
    this.send("uci");
    await this._waitFor("uciok");
    for (const [name, value] of Object.entries(options)) {
      this.send(`setoption name ${name} value ${value}`);
    }
    this.send("isready");
    await this._waitFor("readyok");
  }

  setOptions(options) {
    return this._enqueue(async () => {
      for (const [name, value] of Object.entries(options)) {
        this.send(`setoption name ${name} value ${value}`);
      }
      this.send("isready");
      await this._waitFor("readyok");
    });
  }

  newGame() {
    return this._enqueue(async () => {
      this.send("ucinewgame");
      this.send("isready");
      await this._waitFor("readyok");
    });
  }

  // search(fen, {depth, movetime, multipv, onInfo}) -> {fen, depth, lines, bestmove} | null
  search(fen, { depth, movetime, multipv = 1, onInfo } = {}) {
    const id = ++this.nextId;
    this.cancelBefore = id;
    if (this.job) this.send("stop");
    return this._enqueue(async () => {
      if (id < this.cancelBefore) return null;
      const job = { fen, lines: [], depth: 0, onInfo };
      const done = new Promise((resolve) => { job.resolve = resolve; });
      this.job = job;
      this.send(`setoption name MultiPV value ${multipv}`);
      this.send(`position fen ${fen}`);
      const limits = [];
      if (depth) limits.push(`depth ${depth}`);
      if (movetime) limits.push(`movetime ${movetime}`);
      this.send(`go ${limits.join(" ") || "infinite"}`);
      const result = await done;
      this.job = null;
      return result;
    });
  }

  stop() {
    this.cancelBefore = ++this.nextId;
    if (this.job) this.send("stop");
  }
}
