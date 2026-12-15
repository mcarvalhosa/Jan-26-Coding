/*
 * Galo Lógico: motor do jogo.
 *
 * 9 peças (3 formas x 3 cores) num tabuleiro 3x3. Cada puzzle é um conjunto
 * de pistas com exatamente uma solução. Os puzzles são gerados de forma
 * determinística a partir de (dificuldade, nível), por isso o "Difícil nº 7"
 * é igual em qualquer telemóvel.
 *
 * Peça p:  forma = floor(p / 3), cor = p % 3
 * Casa c:  linha = floor(c / 3), coluna = c % 3
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- básicos ----------
  const shapeOf = (p) => (p / 3) | 0;
  const colorOf = (p) => p % 3;
  const rowOf = (c) => (c / 3) | 0;
  const colOf = (c) => c % 3;
  const attr = (p, a) => (a === 's' ? (p / 3) | 0 : p % 3);

  const SHAPE = ['círculo', 'triângulo', 'quadrado'];
  const SHAPE_PL = ['círculos', 'triângulos', 'quadrados'];
  const COLOR_M = ['vermelho', 'azul', 'amarelo'];
  const COLOR_F = ['vermelha', 'azul', 'amarela'];
  const COLOR_FPL = ['vermelhas', 'azuis', 'amarelas'];
  const pieceName = (p) => SHAPE[shapeOf(p)] + ' ' + COLOR_M[colorOf(p)];

  const ROW_MASK = [0b000000111, 0b000111000, 0b111000000];
  const COL_MASK = [0b001001001, 0b010010010, 0b100100100];
  const CORNER_MASK = 0b101000101; // 0,2,6,8
  const EDGE_MASK = 0b010101010; // 1,3,5,7

  const NB = [];
  const DG = [];
  for (let c = 0; c < 9; c++) {
    let n = 0, d = 0;
    for (let o = 0; o < 9; o++) {
      const dr = Math.abs(rowOf(c) - rowOf(o)), dc = Math.abs(colOf(c) - colOf(o));
      if (dr + dc === 1) n |= 1 << o;
      if (dr === 1 && dc === 1) d |= 1 << o;
    }
    NB.push(n);
    DG.push(d);
  }
  const bitsOf = (m) => { const r = []; for (let i = 0; i < 9; i++) if ((m >> i) & 1) r.push(i); return r; };
  const NB_LIST = NB.map(bitsOf);

  // ---------- textos de zonas ----------
  const CELL_AT = [
    'no canto superior esquerdo', 'no meio da linha de cima', 'no canto superior direito',
    'no meio da coluna da esquerda', 'no centro', 'no meio da coluna da direita',
    'no canto inferior esquerdo', 'no meio da linha de baixo', 'no canto inferior direito',
  ];
  const ROW_AT = ['na linha de cima', 'na linha do meio', 'na linha de baixo'];
  const COL_AT = ['na coluna da esquerda', 'na coluna do meio', 'na coluna da direita'];

  // zona: {k:'cell'|'row'|'col'|'corner'|'edge', i}
  function zoneMask(z) {
    switch (z.k) {
      case 'cell': return 1 << z.i;
      case 'row': return ROW_MASK[z.i];
      case 'col': return COL_MASK[z.i];
      case 'corner': return CORNER_MASK;
      case 'edge': return EDGE_MASK;
    }
    throw new Error('zona desconhecida');
  }
  function zoneAt(z) { // "está ___"
    switch (z.k) {
      case 'cell': return CELL_AT[z.i];
      case 'row': return ROW_AT[z.i];
      case 'col': return COL_AT[z.i];
      case 'corner': return 'num canto';
      case 'edge': return 'numa casa do meio de um lado';
    }
  }
  function zoneIn(z) { // "há ___ peças ___"
    switch (z.k) {
      case 'row': return ROW_AT[z.i];
      case 'col': return COL_AT[z.i];
      case 'corner': return 'nos cantos';
      case 'edge': return 'nas casas do meio dos lados';
      default: return zoneAt(z);
    }
  }
  const lineName = (l) => (l.k === 'row' ? ['A linha de cima', 'A linha do meio', 'A linha de baixo'] : ['A coluna da esquerda', 'A coluna do meio', 'A coluna da direita'])[l.i];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // Marcadores no texto (a interface troca-os por ícones):
  //  ⟦p:i⟧ peça  ⟦s:i⟧ forma  ⟦S:i⟧ forma (plural)  ⟦c:i⟧ cor (fem.)  ⟦C:i⟧ cor (fem. plural)
  const P = (p) => `⟦p:${p}⟧`;
  const S1 = (v) => `⟦s:${v}⟧`;
  const S2 = (v) => `⟦S:${v}⟧`;
  const C1 = (v) => `⟦c:${v}⟧`;
  const C2 = (v) => `⟦C:${v}⟧`;

  function plainText(t) {
    return t.replace(/⟦(\w):(\d)⟧/g, (_, k, i) => {
      i = +i;
      return { p: pieceName(i), s: SHAPE[i], S: SHAPE_PL[i], c: COLOR_F[i], C: COLOR_FPL[i] }[k];
    });
  }

  // ---------- pistas ----------
  // Cada pista tem: params (serializáveis), text, mask (para o mini-tabuleiro)
  // e test(G, Q, o): G[o+casa] = peça, Q[o+peça] = casa.
  const NUM_M = ['nenhum', 'um', 'dois', 'três'];
  const NUM_F = ['nenhuma', 'uma', 'duas', 'três'];

  function buildClue(c) {
    const a = c.a;
    switch (c.t) {
      case 'at': {
        const m = zoneMask(c.z), p = c.p;
        return {
          text: `O ${P(p)} ${c.neg ? 'não ' : ''}está ${zoneAt(c.z)}.`,
          mask: m,
          test: c.neg ? (G, Q, o) => ((m >> Q[o + p]) & 1) === 0 : (G, Q, o) => ((m >> Q[o + p]) & 1) === 1,
        };
      }
      case 'cell': {
        const cell = c.cell, v = c.v, neg = !!c.neg;
        const what = a === 's' ? `um ${S1(v)}` : `uma peça ${C1(v)}`;
        return {
          text: `${cap(CELL_AT[cell])} ${neg ? 'não ' : ''}está ${what}.`,
          mask: 1 << cell,
          test: (G, Q, o) => (attr(G[o + cell], a) === v) !== neg,
        };
      }
      case 'lineAll': {
        const cells = bitsOf(c.l.k === 'row' ? ROW_MASK[c.l.i] : COL_MASK[c.l.i]), v = c.v;
        return {
          text: `${lineName(c.l)} só tem ${a === 's' ? S2(v) : 'peças ' + C2(v)}.`,
          mask: c.l.k === 'row' ? ROW_MASK[c.l.i] : COL_MASK[c.l.i],
          test: (G, Q, o) => attr(G[o + cells[0]], a) === v && attr(G[o + cells[1]], a) === v && attr(G[o + cells[2]], a) === v,
        };
      }
      case 'lineMix': {
        const cells = bitsOf(c.l.k === 'row' ? ROW_MASK[c.l.i] : COL_MASK[c.l.i]);
        return {
          text: `${lineName(c.l)} tem uma peça de cada ${a === 's' ? 'forma' : 'cor'}.`,
          mask: c.l.k === 'row' ? ROW_MASK[c.l.i] : COL_MASK[c.l.i],
          test: (G, Q, o) => {
            const x = attr(G[o + cells[0]], a), y = attr(G[o + cells[1]], a), z = attr(G[o + cells[2]], a);
            return x !== y && y !== z && x !== z;
          },
        };
      }
      case 'group': {
        const ps = a === 's' ? [c.v * 3, c.v * 3 + 1, c.v * 3 + 2] : [c.v, c.v + 3, c.v + 6];
        const f = c.d === 'row' ? rowOf : colOf;
        const who = a === 's' ? `Os três ${S2(c.v)}` : `As três peças ${C2(c.v)}`;
        return {
          text: `${who} estão na mesma ${c.d === 'row' ? 'linha' : 'coluna'}.`,
          mask: 0,
          test: (G, Q, o) => { const x = f(Q[o + ps[0]]); return f(Q[o + ps[1]]) === x && f(Q[o + ps[2]]) === x; },
        };
      }
      case 'next': { // p imediatamente [L/R/U/D] de q
        const p = c.p, q = c.q;
        const word = { L: 'imediatamente à esquerda do', R: 'imediatamente à direita do', U: 'imediatamente acima do', D: 'imediatamente abaixo do' }[c.d];
        let test;
        if (c.d === 'L') test = (G, Q, o) => Q[o + q] === Q[o + p] + 1 && colOf(Q[o + p]) < 2;
        else if (c.d === 'R') test = (G, Q, o) => Q[o + p] === Q[o + q] + 1 && colOf(Q[o + q]) < 2;
        else if (c.d === 'U') test = (G, Q, o) => Q[o + q] === Q[o + p] + 3;
        else test = (G, Q, o) => Q[o + p] === Q[o + q] + 3;
        return { text: `O ${P(p)} está ${word} ${P(q)}.`, mask: 0, test };
      }
      case 'far': { // p numa coluna/linha mais à esquerda/direita/acima/abaixo de q
        const p = c.p, q = c.q;
        const word = {
          L: 'numa coluna mais à esquerda do que o', R: 'numa coluna mais à direita do que o',
          U: 'numa linha mais acima do que o', D: 'numa linha mais abaixo do que o',
        }[c.d];
        const f = c.d === 'L' || c.d === 'R' ? colOf : rowOf;
        const less = c.d === 'L' || c.d === 'U';
        return {
          text: `O ${P(p)} está ${word} ${P(q)}.`,
          mask: 0,
          test: less ? (G, Q, o) => f(Q[o + p]) < f(Q[o + q]) : (G, Q, o) => f(Q[o + p]) > f(Q[o + q]),
        };
      }
      case 'adj': {
        const p = c.p, q = c.q, neg = !!c.neg;
        return {
          text: neg ? `O ${P(p)} e o ${P(q)} não estão lado a lado.` : `O ${P(p)} e o ${P(q)} estão lado a lado.`,
          mask: 0,
          test: (G, Q, o) => (((NB[Q[o + p]] >> Q[o + q]) & 1) === 1) !== neg,
        };
      }
      case 'diag': {
        const p = c.p, q = c.q;
        return {
          text: `O ${P(p)} e o ${P(q)} tocam-se só pelo canto (na diagonal).`,
          mask: 0,
          test: (G, Q, o) => ((DG[Q[o + p]] >> Q[o + q]) & 1) === 1,
        };
      }
      case 'same': {
        const p = c.p, q = c.q, neg = !!c.neg, f = c.d === 'row' ? rowOf : colOf;
        const w = c.d === 'row' ? 'linha' : 'coluna';
        return {
          text: `O ${P(p)} e o ${P(q)} ${neg ? 'não ' : ''}estão na mesma ${w}.`,
          mask: 0,
          test: (G, Q, o) => (f(Q[o + p]) === f(Q[o + q])) !== neg,
        };
      }
      case 'nb': { // p tem (ou não tem) ao lado uma peça com atributo v
        const p = c.p, v = c.v, neg = !!c.neg;
        let what;
        if (a === 's') what = neg ? `nenhum ${S1(v)}` : `um ${S1(v)}`;
        else what = neg ? `nenhuma peça ${C1(v)}` : `uma peça ${C1(v)}`;
        return {
          text: `O ${P(p)} ${neg ? 'não tem' : 'tem'} ${what} ao lado.`,
          mask: 0,
          test: (G, Q, o) => {
            const l = NB_LIST[Q[o + p]];
            let has = false;
            for (let i = 0; i < l.length; i++) if (attr(G[o + l[i]], a) === v) { has = true; break; }
            return has !== neg;
          },
        };
      }
      case 'count': {
        const m = zoneMask(c.z), cells = bitsOf(m), v = c.v, n = c.n;
        let text;
        if (a === 's') {
          if (n === 0) text = `Nenhum ${S1(v)} está ${zoneAt(c.z)}.`;
          else if (n === 1) text = `Há exatamente um ${S1(v)} ${zoneIn(c.z)}.`;
          else text = `Há exatamente ${NUM_M[n]} ${S2(v)} ${zoneIn(c.z)}.`;
        } else {
          if (n === 0) text = `Nenhuma peça ${C1(v)} está ${zoneAt(c.z)}.`;
          else if (n === 1) text = `Há exatamente uma peça ${C1(v)} ${zoneIn(c.z)}.`;
          else text = `Há exatamente ${NUM_F[n]} peças ${C2(v)} ${zoneIn(c.z)}.`;
        }
        return {
          text, mask: m,
          test: (G, Q, o) => {
            let k = 0;
            for (let i = 0; i < cells.length; i++) if (attr(G[o + cells[i]], a) === v) k++;
            return k === n;
          },
        };
      }
      case 'glob': {
        const k = c.k;
        const T = {
          adjColor: 'Duas peças da mesma cor nunca estão lado a lado.',
          adjShape: 'Duas peças da mesma forma nunca estão lado a lado.',
          rowsColor: 'Cada linha tem uma peça de cada cor.',
          rowsShape: 'Cada linha tem uma peça de cada forma.',
          colsColor: 'Cada coluna tem uma peça de cada cor.',
          colsShape: 'Cada coluna tem uma peça de cada forma.',
        };
        return { text: T[k], mask: 0, test: GLOBAL_TEST[k] };
      }
    }
    throw new Error('pista desconhecida: ' + c.t);
  }

  const H_PAIRS = [[0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8]];
  const V_PAIRS = [[0, 3], [3, 6], [1, 4], [4, 7], [2, 5], [5, 8]];
  const ALL_PAIRS = H_PAIRS.concat(V_PAIRS);
  const lineDistinct = (G, o, a, x, y, z) => {
    const p = attr(G[o + x], a), q = attr(G[o + y], a), r = attr(G[o + z], a);
    return p !== q && q !== r && p !== r;
  };
  const GLOBAL_TEST = {
    adjColor: (G, Q, o) => ALL_PAIRS.every(([x, y]) => G[o + x] % 3 !== G[o + y] % 3),
    adjShape: (G, Q, o) => ALL_PAIRS.every(([x, y]) => ((G[o + x] / 3) | 0) !== ((G[o + y] / 3) | 0)),
    rowsColor: (G, Q, o) => lineDistinct(G, o, 'c', 0, 1, 2) && lineDistinct(G, o, 'c', 3, 4, 5) && lineDistinct(G, o, 'c', 6, 7, 8),
    rowsShape: (G, Q, o) => lineDistinct(G, o, 's', 0, 1, 2) && lineDistinct(G, o, 's', 3, 4, 5) && lineDistinct(G, o, 's', 6, 7, 8),
    colsColor: (G, Q, o) => lineDistinct(G, o, 'c', 0, 3, 6) && lineDistinct(G, o, 'c', 1, 4, 7) && lineDistinct(G, o, 'c', 2, 5, 8),
    colsShape: (G, Q, o) => lineDistinct(G, o, 's', 0, 3, 6) && lineDistinct(G, o, 's', 1, 4, 7) && lineDistinct(G, o, 's', 2, 5, 8),
  };

  // ---------- aleatoriedade determinística ----------
  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  function mulberry32(a) {
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const ri = (rng, n) => Math.floor(rng() * n);
  const pick = (rng, arr) => arr[ri(rng, arr.length)];
  function shuffle(rng, arr) {
    for (let i = arr.length - 1; i > 0; i--) { const j = ri(rng, i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }

  // ---------- todas as 9! disposições ----------
  const NPERM = 362880;
  let PG = null, PQ = null;
  function perms() {
    if (PG) return;
    PG = new Uint8Array(NPERM * 9);
    PQ = new Uint8Array(NPERM * 9);
    const a = [0, 1, 2, 3, 4, 5, 6, 7, 8], c = new Array(9).fill(0);
    let k = 0;
    const emit = () => { const o = k * 9; for (let i = 0; i < 9; i++) { PG[o + i] = a[i]; PQ[o + a[i]] = i; } k++; };
    emit();
    let i = 1;
    while (i < 9) { // algoritmo de Heap
      if (c[i] < i) {
        const j = i % 2 === 0 ? 0 : c[i];
        const t = a[j]; a[j] = a[i]; a[i] = t;
        emit();
        c[i]++; i = 1;
      } else { c[i] = 0; i++; }
    }
  }

  // ---------- geradores de pistas (verdadeiras para a solução) ----------
  const LINES = [0, 1, 2].map((i) => ({ k: 'row', i })).concat([0, 1, 2].map((i) => ({ k: 'col', i })));
  const ZONES_NEG = LINES.concat([{ k: 'corner' }, { k: 'edge' }, { k: 'cell', i: 4 }]);
  const ZONES_COUNT = LINES.concat([{ k: 'corner' }, { k: 'edge' }]);
  const randAttr = (rng) => (rng() < 0.5 ? 's' : 'c');

  const GEN = {
    atCell: (rng, g, q) => { const p = ri(rng, 9); return { t: 'at', p, z: { k: 'cell', i: q[p] } }; },
    atLine: (rng, g, q) => {
      const p = ri(rng, 9);
      return rng() < 0.5 ? { t: 'at', p, z: { k: 'row', i: rowOf(q[p]) } } : { t: 'at', p, z: { k: 'col', i: colOf(q[p]) } };
    },
    atZone: (rng, g, q) => {
      const p = ri(rng, 9), c = q[p];
      if (c === 4) return null;
      return { t: 'at', p, z: { k: (CORNER_MASK >> c) & 1 ? 'corner' : 'edge' } };
    },
    atNeg: (rng, g, q) => {
      const p = ri(rng, 9);
      const z = pick(rng, ZONES_NEG.filter((z) => !((zoneMask(z) >> q[p]) & 1)));
      return { t: 'at', p, z, neg: true };
    },
    cell: (rng, g) => { const cell = ri(rng, 9), a = randAttr(rng); return { t: 'cell', cell, a, v: attr(g[cell], a) }; },
    cellNeg: (rng, g) => {
      const cell = ri(rng, 9), a = randAttr(rng), real = attr(g[cell], a);
      return { t: 'cell', cell, a, v: pick(rng, [0, 1, 2].filter((x) => x !== real)), neg: true };
    },
    lineAll: (rng, g) => {
      for (const l of shuffle(rng, LINES.slice())) for (const a of shuffle(rng, ['s', 'c'])) {
        const cells = bitsOf(l.k === 'row' ? ROW_MASK[l.i] : COL_MASK[l.i]);
        const v = attr(g[cells[0]], a);
        if (cells.every((x) => attr(g[x], a) === v)) return { t: 'lineAll', l, a, v };
      }
      return null;
    },
    lineMix: (rng, g) => {
      for (const l of shuffle(rng, LINES.slice())) for (const a of shuffle(rng, ['s', 'c'])) {
        const cells = bitsOf(l.k === 'row' ? ROW_MASK[l.i] : COL_MASK[l.i]);
        const s = new Set(cells.map((x) => attr(g[x], a)));
        if (s.size === 3) return { t: 'lineMix', l, a };
      }
      return null;
    },
    group: (rng, g, q) => {
      const opts = [];
      for (const a of ['s', 'c']) for (let v = 0; v < 3; v++) for (const d of ['row', 'col']) opts.push({ a, v, d });
      for (const o of shuffle(rng, opts)) {
        const ps = o.a === 's' ? [o.v * 3, o.v * 3 + 1, o.v * 3 + 2] : [o.v, o.v + 3, o.v + 6];
        const f = o.d === 'row' ? rowOf : colOf;
        if (f(q[ps[0]]) === f(q[ps[1]]) && f(q[ps[1]]) === f(q[ps[2]])) return { t: 'group', ...o };
      }
      return null;
    },
    next: (rng, g) => {
      const [x, y] = pick(rng, ALL_PAIRS); // x antes de y (esquerda ou acima)
      const horiz = y === x + 1;
      if (rng() < 0.5) return { t: 'next', p: g[x], q: g[y], d: horiz ? 'L' : 'U' };
      return { t: 'next', p: g[y], q: g[x], d: horiz ? 'R' : 'D' };
    },
    far: (rng, g, q) => {
      const p = ri(rng, 9);
      let r = ri(rng, 8); if (r >= p) r++;
      const opts = [];
      if (colOf(q[p]) !== colOf(q[r])) opts.push(colOf(q[p]) < colOf(q[r]) ? 'L' : 'R');
      if (rowOf(q[p]) !== rowOf(q[r])) opts.push(rowOf(q[p]) < rowOf(q[r]) ? 'U' : 'D');
      return { t: 'far', p, q: r, d: pick(rng, opts) };
    },
    adj: (rng, g, q) => { const p = ri(rng, 9); return { t: 'adj', p, q: g[pick(rng, NB_LIST[q[p]])] }; },
    adjNeg: (rng, g, q) => {
      const p = ri(rng, 9);
      const others = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((x) => x !== p && !((NB[q[p]] >> q[x]) & 1));
      return { t: 'adj', p, q: pick(rng, others), neg: true };
    },
    diag: (rng, g, q) => { const p = ri(rng, 9); return { t: 'diag', p, q: g[pick(rng, bitsOf(DG[q[p]]))] }; },
    same: (rng, g, q) => {
      const p = ri(rng, 9), d = rng() < 0.5 ? 'row' : 'col';
      const m = d === 'row' ? ROW_MASK[rowOf(q[p])] : COL_MASK[colOf(q[p])];
      return { t: 'same', p, q: g[pick(rng, bitsOf(m & ~(1 << q[p])))], d };
    },
    sameNeg: (rng, g, q) => {
      const p = ri(rng, 9), d = rng() < 0.5 ? 'row' : 'col';
      const m = d === 'row' ? ROW_MASK[rowOf(q[p])] : COL_MASK[colOf(q[p])];
      return { t: 'same', p, q: g[pick(rng, bitsOf(0x1ff & ~m))], d, neg: true };
    },
    nb: (rng, g, q) => {
      const p = ri(rng, 9), a = randAttr(rng);
      return { t: 'nb', p, a, v: attr(g[pick(rng, NB_LIST[q[p]])], a) };
    },
    nbNeg: (rng, g, q) => {
      const p = ri(rng, 9), a = randAttr(rng);
      const present = new Set(NB_LIST[q[p]].map((x) => attr(g[x], a)));
      const free = [0, 1, 2].filter((v) => !present.has(v));
      return free.length ? { t: 'nb', p, a, v: pick(rng, free), neg: true } : null;
    },
    count: (rng, g) => {
      const z = pick(rng, ZONES_COUNT), a = randAttr(rng), v = ri(rng, 3);
      const n = bitsOf(zoneMask(z)).filter((x) => attr(g[x], a) === v).length;
      if (n === 3 && (z.k === 'row' || z.k === 'col')) return { t: 'lineAll', l: z, a, v };
      return { t: 'count', z, a, v, n };
    },
    glob: (rng, g, q) => {
      const ks = Object.keys(GLOBAL_TEST).filter((k) => GLOBAL_TEST[k](g, q, 0));
      return ks.length ? { t: 'glob', k: pick(rng, ks) } : null;
    },
  };

  // ---------- dificuldades ----------
  const DIFFS = {
    facil: {
      name: 'Fácil', policy: 'strong', sample: 6, minimize: false, maxClues: 12,
      weights: { atCell: 2, atLine: 4, atZone: 1, cell: 3, next: 3, same: 1 },
    },
    medio: {
      name: 'Médio', policy: 'random', sample: 6, minimize: true, maxClues: 16,
      weights: { atCell: 1, atLine: 2, atNeg: 2, atZone: 1, cell: 2, cellNeg: 1, next: 3, same: 2, lineAll: 1, lineMix: 1, group: 1, nb: 2, count: 2 },
    },
    dificil: {
      name: 'Difícil', policy: 'random', sample: 6, minimize: true, maxClues: 18,
      weights: { atLine: 1, atNeg: 2, cell: 1, cellNeg: 2, next: 2, adj: 2, adjNeg: 2, diag: 1, far: 2, same: 1, sameNeg: 1, lineMix: 1, group: 1, nb: 2, nbNeg: 2, count: 3, glob: 1 },
    },
    mestre: {
      name: 'Mestre', policy: 'weak', sample: 4, minimize: true, maxClues: 60,
      weights: { atNeg: 2, cellNeg: 2, adj: 2, adjNeg: 3, diag: 2, far: 3, sameNeg: 2, nb: 2, nbNeg: 3, count: 3, glob: 1, lineMix: 1, next: 1 },
    },
  };

  function weightedPick(rng, weights) {
    const ks = Object.keys(weights);
    let tot = 0;
    for (const k of ks) tot += weights[k];
    let r = rng() * tot;
    for (const k of ks) { r -= weights[k]; if (r < 0) return k; }
    return ks[ks.length - 1];
  }

  // Bitset (sobre as 9! disposições) das que satisfazem cada pista.
  function clueBitsets(clues) {
    const W = Math.ceil(NPERM / 32);
    const bs = clues.map(() => new Uint32Array(W));
    for (let k = 0, o = 0; k < NPERM; k++, o += 9) {
      for (let j = 0; j < clues.length; j++) if (clues[j].test(PG, PQ, o)) bs[j][k >> 5] |= 1 << (k & 31);
    }
    return bs;
  }
  function countAnd(bs, idx, limit) {
    const W = bs[0].length;
    let n = 0;
    for (let w = 0; w < W; w++) {
      let x = 0xffffffff;
      for (let j = 0; j < idx.length; j++) { x &= bs[idx[j]][w]; if (!x) break; }
      if (w === W - 1) x &= (1 << (NPERM & 31)) - 1 || 0xffffffff;
      while (x) { x &= x - 1; if (++n >= limit) return n; }
    }
    return n;
  }

  function tryGenerate(cfg, rng) {
    const g = shuffle(rng, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const q = new Array(9);
    g.forEach((p, c) => (q[p] = c));

    let surv = null; // null = todas
    let survN = NPERM;
    const chosen = [], keys = new Set();
    let stall = 0;

    while (survN > 1 && chosen.length < cfg.maxClues && stall < 20) {
      const cands = [];
      for (let tries = 0; cands.length < cfg.sample && tries < 80; tries++) {
        const params = GEN[weightedPick(rng, cfg.weights)](rng, g, q);
        if (!params) continue;
        const key = JSON.stringify(params);
        if (keys.has(key) || cands.some((c) => c.key === key)) continue;
        cands.push({ params, key, clue: buildClue(params), cnt: 0 });
      }
      const nC = cands.length;
      if (surv === null) {
        for (let k = 0, o = 0; k < NPERM; k++, o += 9)
          for (let j = 0; j < nC; j++) if (cands[j].clue.test(PG, PQ, o)) cands[j].cnt++;
      } else {
        for (let i = 0; i < survN; i++) {
          const o = surv[i] * 9;
          for (let j = 0; j < nC; j++) if (cands[j].clue.test(PG, PQ, o)) cands[j].cnt++;
        }
      }
      const useful = cands.filter((c) => c.cnt < survN);
      if (!useful.length) { stall++; continue; }
      let best;
      if (cfg.policy === 'strong') best = useful.reduce((a, b) => (b.cnt < a.cnt ? b : a));
      else if (cfg.policy === 'weak') best = useful.reduce((a, b) => (b.cnt > a.cnt ? b : a));
      else best = pick(rng, useful);

      chosen.push(best);
      keys.add(best.key);
      const t = best.clue.test;
      const next = new Int32Array(best.cnt);
      let n = 0;
      if (surv === null) { for (let k = 0; k < NPERM; k++) if (t(PG, PQ, k * 9)) next[n++] = k; }
      else for (let i = 0; i < survN; i++) if (t(PG, PQ, surv[i] * 9)) next[n++] = surv[i];
      surv = next;
      survN = n;
    }
    if (survN !== 1) return null;

    let clues = chosen;
    if (cfg.minimize) {
      const bs = clueBitsets(clues.map((c) => c.clue));
      let keep = clues.map((_, i) => i);
      for (const i of shuffle(rng, keep.slice())) {
        const without = keep.filter((x) => x !== i);
        if (countAnd(bs, without, 2) === 1) keep = without;
      }
      clues = keep.map((i) => clues[i]);
    }
    return { solution: g, clues: clues.map((c) => c.params) };
  }

  const cache = new Map();
  function generate(diff, level) {
    const id = diff + '#' + level;
    if (cache.has(id)) return cache.get(id);
    perms();
    const cfg = DIFFS[diff];
    const rng = mulberry32(hashStr('galo-logico|' + diff + '|' + level));
    let res = null;
    for (let attempt = 0; !res && attempt < 40; attempt++) res = tryGenerate(cfg, rng);
    if (!res) throw new Error('não foi possível gerar o puzzle');
    const puzzle = hydrate({ diff, level, solution: res.solution, clues: res.clues });
    cache.set(id, puzzle);
    return puzzle;
  }

  // Reconstrói um puzzle a partir da forma serializável {diff, level, solution, clues:[params]}.
  function hydrate(d) {
    return {
      diff: d.diff, level: d.level, solution: d.solution.slice(),
      clues: d.clues.map((params) => { const b = buildClue(params); return { params, text: b.text, mask: b.mask, test: b.test }; }),
    };
  }
  const serialize = (pz) => ({ diff: pz.diff, level: pz.level, solution: pz.solution, clues: pz.clues.map((c) => c.params) });

  // ---------- verificação ----------
  function posOf(grid) { const q = new Array(9).fill(-1); grid.forEach((p, c) => { if (p >= 0) q[p] = c; }); return q; }

  // Tabuleiro completo: lista de índices das pistas que falham.
  function failing(puzzle, grid) {
    const q = posOf(grid);
    return puzzle.clues.map((c, i) => (c.test(grid, q, 0) ? -1 : i)).filter((i) => i >= 0);
  }

  // Tabuleiro parcial: para cada pista, 'ok' (cumprida em qualquer caso),
  // 'bad' (já impossível) ou 'open'.
  function clueStatus(puzzle, grid) {
    const placed = [];
    grid.forEach((p, c) => { if (p >= 0) placed.push([p, c]); });
    const n = puzzle.clues.length;
    if (!placed.length) return new Array(n).fill('open');
    perms();
    const anyT = new Array(n).fill(false), anyF = new Array(n).fill(false);
    for (let k = 0, o = 0; k < NPERM; k++, o += 9) {
      let ok = true;
      for (let i = 0; i < placed.length; i++) if (PQ[o + placed[i][0]] !== placed[i][1]) { ok = false; break; }
      if (!ok) continue;
      for (let j = 0; j < n; j++) { if (puzzle.clues[j].test(PG, PQ, o)) anyT[j] = true; else anyF[j] = true; }
    }
    return puzzle.clues.map((_, j) => (!anyT[j] ? 'bad' : !anyF[j] ? 'ok' : 'open'));
  }

  // Número de soluções (para testes).
  function countSolutions(puzzle, limit = 2) {
    perms();
    let n = 0;
    for (let k = 0, o = 0; k < NPERM; k++, o += 9) {
      if (puzzle.clues.every((c) => c.test(PG, PQ, o)) && ++n >= limit) break;
    }
    return n;
  }

  return {
    DIFFS, SHAPE, SHAPE_PL, COLOR_M, COLOR_F, COLOR_FPL,
    shapeOf, colorOf, pieceName, plainText,
    generate, hydrate, serialize, failing, clueStatus, countSolutions,
  };
});
