// Minimal interactive chessboard: drag or click to move, legal-move dots,
// highlights, arrows (SVG) and animated piece moves.

const FILES = "abcdefgh";

export function squareXY(square, orientation) {
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]) - 1;
  return orientation === "w" ? [file, 7 - rank] : [7 - file, rank];
}

function xyToSquare(x, y, orientation) {
  if (x < 0 || x > 7 || y < 0 || y > 7) return null;
  return orientation === "w" ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
}

export class Board {
  // options: {onMove(from, to) -> void, legalTargets(from) -> [squares], canDrag(square) -> bool}
  constructor(root, options) {
    this.root = root;
    this.options = options;
    this.orientation = "w";
    this.pieces = new Map(); // square -> element
    this.interactive = true;
    this.selected = null;
    this.drag = null;

    root.classList.add("board");
    root.innerHTML = "";
    this.squaresLayer = this._layer("squares");
    this.markLayer = this._layer("marks");
    this.pieceLayer = this._layer("pieces");
    this.arrowLayer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.arrowLayer.setAttribute("viewBox", "0 0 8 8");
    this.arrowLayer.classList.add("arrows");
    root.appendChild(this.arrowLayer);
    this.promoLayer = this._layer("promo");

    this._buildSquares();
    root.addEventListener("pointerdown", (e) => this._pointerDown(e));
    window.addEventListener("pointermove", (e) => this._pointerMove(e));
    window.addEventListener("pointerup", (e) => this._pointerUp(e));
    this.marks = { lastMove: null, check: null, highlights: [] };
  }

  _layer(cls) {
    const el = document.createElement("div");
    el.className = cls;
    this.root.appendChild(el);
    return el;
  }

  _buildSquares() {
    this.squaresLayer.innerHTML = "";
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const square = xyToSquare(x, y, this.orientation);
        const el = document.createElement("div");
        const dark = (FILES.indexOf(square[0]) + Number(square[1])) % 2 === 1;
        el.className = `sq ${dark ? "dark" : "light"}`;
        el.style.gridColumn = x + 1;
        el.style.gridRow = y + 1;
        if (y === 7) el.insertAdjacentHTML("beforeend", `<span class="coord file">${square[0]}</span>`);
        if (x === 0) el.insertAdjacentHTML("beforeend", `<span class="coord rank">${square[1]}</span>`);
        this.squaresLayer.appendChild(el);
      }
    }
  }

  setOrientation(color) {
    if (color === this.orientation) return;
    this.orientation = color;
    this._buildSquares();
    for (const [square, el] of this.pieces) this._place(el, square);
    this._renderMarks();
  }

  setInteractive(value) {
    this.interactive = value;
    if (!value) this._select(null);
  }

  // position: Map/obj square -> "wp", "bk", ...
  setPosition(position, { animate = true } = {}) {
    const next = new Map(Object.entries(position));
    const old = new Map(this.pieces);
    const result = new Map();

    // Keep pieces that did not change.
    for (const [square, code] of next) {
      const el = old.get(square);
      if (el && el.dataset.code === code) {
        result.set(square, el);
        old.delete(square);
        next.delete(square);
      }
    }
    // Move a vanished piece of the same kind to each new square (animation).
    for (const [square, code] of next) {
      let match = null;
      for (const [oldSquare, el] of old) {
        if (el.dataset.code === code) { match = [oldSquare, el]; break; }
      }
      let el;
      if (match && animate) {
        old.delete(match[0]);
        el = match[1];
      } else {
        el = document.createElement("div");
        el.className = `piece ${code}`;
        el.dataset.code = code;
        this.pieceLayer.appendChild(el);
      }
      el.dataset.square = square;
      this._place(el, square);
      result.set(square, el);
    }
    for (const el of old.values()) el.remove();
    this.pieces = result;
    this._select(null);
  }

  _place(el, square) {
    const [x, y] = squareXY(square, this.orientation);
    el.dataset.square = square;
    el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  setLastMove(from, to) { this.marks.lastMove = from ? [from, to] : null; this._renderMarks(); }
  setCheck(square) { this.marks.check = square; this._renderMarks(); }
  setHighlights(list) { this.marks.highlights = list || []; this._renderMarks(); }

  _mark(square, cls) {
    const [x, y] = squareXY(square, this.orientation);
    const el = document.createElement("div");
    el.className = `mark ${cls}`;
    el.style.gridColumn = x + 1;
    el.style.gridRow = y + 1;
    this.markLayer.appendChild(el);
  }

  _renderMarks() {
    this.markLayer.innerHTML = "";
    if (this.marks.lastMove) for (const sq of this.marks.lastMove) this._mark(sq, "last");
    for (const h of this.marks.highlights) this._mark(h.square, h.cls);
    if (this.marks.check) this._mark(this.marks.check, "check");
    if (this.selected) {
      this._mark(this.selected, "selected");
      for (const target of this.targets) {
        this._mark(target, this.pieces.has(target) ? "target capture" : "target");
      }
    }
  }

  // arrows: [{from, to, color}] with color one of: good, bad, info, best
  setArrows(arrows) {
    const svg = this.arrowLayer;
    svg.innerHTML = `
      <defs>${["good", "bad", "info", "best", "line"].map((c) => `
        <marker id="head-${c}" class="head ${c}" markerWidth="4" markerHeight="4" refX="2.05" refY="2" orient="auto">
          <path d="M0,0 L4,2 L0,4 Z"/>
        </marker>`).join("")}
      </defs>`;
    for (const arrow of arrows || []) {
      if (arrow.from === arrow.to) continue;
      const [x1, y1] = squareXY(arrow.from, this.orientation);
      const [x2, y2] = squareXY(arrow.to, this.orientation);
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      const shorten = 0.42;
      const ex = x2 + 0.5 - (dx / len) * shorten;
      const ey = y2 + 0.5 - (dy / len) * shorten;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", x1 + 0.5);
      line.setAttribute("y1", y1 + 0.5);
      line.setAttribute("x2", ex);
      line.setAttribute("y2", ey);
      line.setAttribute("class", `arrow ${arrow.color || "info"}`);
      line.setAttribute("marker-end", `url(#head-${arrow.color || "info"})`);
      svg.appendChild(line);
    }
  }

  // Ask which piece to promote to; resolves "q" | "r" | "b" | "n" or null.
  askPromotion(color, square) {
    return new Promise((resolve) => {
      const [x, y] = squareXY(square, this.orientation);
      const layer = this.promoLayer;
      layer.innerHTML = "";
      layer.classList.add("open");
      const close = (choice) => { layer.classList.remove("open"); layer.innerHTML = ""; resolve(choice); };
      ["q", "r", "b", "n"].forEach((p, i) => {
        const btn = document.createElement("button");
        btn.className = `piece promo-choice ${color}${p}`;
        btn.style.gridColumn = x + 1;
        btn.style.gridRow = y < 4 ? y + 1 + i : y + 1 - i;
        btn.setAttribute("aria-label", { q: "Dama", r: "Torre", b: "Bispo", n: "Cavalo" }[p]);
        btn.addEventListener("click", (e) => { e.stopPropagation(); close(p); });
        layer.appendChild(btn);
      });
      layer.onclick = () => close(null);
    });
  }

  // ---- interaction ----

  _eventSquare(e) {
    const rect = this.root.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * 8);
    return xyToSquare(x, y, this.orientation);
  }

  _select(square) {
    this.selected = square;
    this.targets = square ? this.options.legalTargets(square) : [];
    this._renderMarks();
  }

  _tryMove(from, to) {
    if (!this.targets.includes(to)) return false;
    this._select(null);
    this.options.onMove(from, to);
    return true;
  }

  _pointerDown(e) {
    if (!this.interactive || e.button > 0) return;
    const square = this._eventSquare(e);
    if (!square) return;
    if (this.selected && square !== this.selected && this._tryMove(this.selected, square)) return;
    const el = this.pieces.get(square);
    if (el && this.options.canDrag(square)) {
      e.preventDefault();
      this._select(square);
      const rect = this.root.getBoundingClientRect();
      this.drag = { from: square, el, size: rect.width / 8, rect, moved: false, startX: e.clientX, startY: e.clientY };
      el.classList.add("dragging");
    } else {
      this._select(null);
    }
  }

  _pointerMove(e) {
    if (!this.drag) return;
    const d = this.drag;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return;
    d.moved = true;
    const x = e.clientX - d.rect.left - d.size / 2;
    const y = e.clientY - d.rect.top - d.size / 2;
    d.el.style.transform = `translate(${x}px, ${y}px)`;
  }

  _pointerUp(e) {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = null;
    d.el.classList.remove("dragging");
    const target = this._eventSquare(e);
    if (d.moved && target && target !== d.from && this._tryMove(d.from, target)) return;
    this._place(d.el, d.from);
  }
}
