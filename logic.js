/*
 * Galo Lógico: motor do jogo.
 *
 * 9 peças (3 formas x 3 cores) num tabuleiro 3x3. Cada puzzle tem no máximo
 * 9 pistas e exatamente uma solução. Os puzzles são gerados de forma
 * determinística a partir de (dificuldade, nível): o "Difícil nº 7" é igual
 * em qualquer telemóvel.
 *
 * Peça p:  forma = floor(p / 3), cor = p % 3
 * Casa c:  linha = floor(c / 3), coluna = c % 3
 *
 * As pistas são desenhos (a interface desenha-os a partir de params):
 *  - fix:  tabuleiro com moldura, posições exatas.        {t:'fix', k:[9 fichas], neg}
 *  - zone: uma peça e uma zona do tabuleiro.              {t:'zone', p, z, neg}
 *  - pat:  desenho solto, pode estar em qualquer sítio.   {t:'pat', w, h, k:[w*h fichas], rot, neg}
 * Ficha: 'p4' peça 4, 's1' qualquer triângulo, 'c2' qualquer peça amarela, '' nada.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_CLUES = 9;

  // ---------- básicos ----------
  const shapeOf = (p) => (p / 3) | 0;
  const colorOf = (p) => p % 3;
  const rowOf = (c) => (c / 3) | 0;
  const colOf = (c) => c % 3;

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
  const bitsOf = (m) => { const r = []; for (let i = 0; i < 9; i++) if ((m >> i) & 1) r.push(i); return r; };

  // ficha -> [tipo, valor]: tipo 0 peça, 1 forma, 2 cor
  const TK = { p: 0, s: 1, c: 2 };
  const tokParse = (t) => [TK[t[0]], +t[1]];
  const matchK = (piece, kind, v) => (kind === 0 ? piece === v : kind === 1 ? ((piece / 3) | 0) === v : piece % 3 === v);

  // ---------- zonas ----------
  const CELL_AT = [
    'no canto superior esquerdo', 'no meio da linha de cima', 'no canto superior direito',
    'no meio da coluna da esquerda', 'no centro', 'no meio da coluna da direita',
    'no canto inferior esquerdo', 'no meio da linha de baixo', 'no canto inferior direito',
  ];
  const ROW_AT = ['na linha de cima', 'na linha do meio', 'na linha de baixo'];
  const COL_AT = ['na coluna da esquerda', 'na coluna do meio', 'na coluna da direita'];
  function zoneMask(z) {
    switch (z.k) {
      case 'row': return ROW_MASK[z.i];
      case 'col': return COL_MASK[z.i];
      case 'corner': return CORNER_MASK;
      case 'edge': return EDGE_MASK;
      case 'cell': return 1 << z.i;
    }
    throw new Error('zona desconhecida');
  }
  function zoneAt(z) {
    switch (z.k) {
      case 'row': return ROW_AT[z.i];
      case 'col': return COL_AT[z.i];
      case 'corner': return 'num canto';
      case 'edge': return 'numa casa do meio de um lado';
      case 'cell': return CELL_AT[z.i];
    }
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- texto (para quem prefere ler, e para acessibilidade) ----------
  // Marcadores: ⟦p:i⟧ peça  ⟦s:i⟧ forma  ⟦c:i⟧ cor (fem.); a interface troca-os por ícones.
  function np(tok, form) { // form: 'o' (sujeito), 'de', 'nenhum'
    const [k, v] = tokParse(tok);
    if (k === 0) return { o: `o ⟦p:${v}⟧`, de: `do ⟦p:${v}⟧`, nenhum: `o ⟦p:${v}⟧` }[form];
    if (k === 1) return { o: `um ⟦s:${v}⟧`, de: `de um ⟦s:${v}⟧`, nenhum: `nenhum ⟦s:${v}⟧` }[form];
    return { o: `uma peça ⟦c:${v}⟧`, de: `de uma peça ⟦c:${v}⟧`, nenhum: `nenhuma peça ⟦c:${v}⟧` }[form];
  }
  function relWord(dx, dy) { // posição de A em relação a B (A - B)
    const h = dx < 0 ? 'à esquerda' : 'à direita', v = dy < 0 ? 'acima' : 'abaixo';
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ay === 0) return ax === 1 ? `imediatamente ${h}` : `duas casas ${h}`;
    if (ax === 0) return ay === 1 ? `imediatamente ${v}` : `duas casas ${v}`;
    return `na diagonal, ${v} e ${h}`;
  }
  function plainText(t) {
    return t.replace(/⟦(\w):(\d)⟧/g, (_, k, i) => ({ p: pieceName(+i), s: SHAPE[+i], c: COLOR_F[+i] }[k]));
  }

  function textOf(c) {
    if (c.t === 'zone') return `O ⟦p:${c.p}⟧ ${c.neg ? 'não ' : ''}está ${zoneAt(c.z)}.`;
    if (c.t === 'fix') {
      const parts = [];
      c.k.forEach((tok, cell) => { if (tok) parts.push(`${CELL_AT[cell]} ${c.neg ? 'não ' : ''}está ${np(tok, 'o')}`); });
      return cap(parts.join(' e ')) + '.';
    }
    // pat
    const toks = [];
    c.k.forEach((tok, i) => { if (tok) toks.push({ tok, x: i % c.w, y: (i / c.w) | 0 }); });
    const [A, ...rest] = toks;
    const aPiece = A.tok[0] === 'p';
    if (toks.length === 2 && c.rot) {
      const B = rest[0], dx = Math.abs(A.x - B.x), dy = Math.abs(A.y - B.y);
      const rel = dx + dy === 1 ? 'ao lado' : dx === 1 && dy === 1 ? 'na diagonal' : 'a duas casas';
      const tail = dx + dy === 2 && (dx === 0 || dy === 0) ? ', na mesma linha ou coluna' : '';
      if (!c.neg) return aPiece ? `${cap(np(A.tok, 'o'))} está ${rel} ${np(B.tok, 'de')}${tail}.` : `Há ${np(A.tok, 'o')} ${rel} ${np(B.tok, 'de')}${tail}.`;
      return `${cap(np(A.tok, 'nenhum'))} ${aPiece ? 'não ' : ''}está ${rel} ${np(B.tok, 'de')}${tail}.`;
    }
    const rels = rest.map((B) => `${relWord(A.x - B.x, A.y - B.y)} ${np(B.tok, 'de')}`).join(' e ');
    const extra = c.rot ? ' (o desenho pode estar rodado)' : '';
    if (!c.neg) return (aPiece ? `${cap(np(A.tok, 'o'))} está ${rels}` : `Há ${np(A.tok, 'o')} ${rels}`) + extra + '.';
    if (toks.length === 2) return `${cap(np(A.tok, 'nenhum'))} ${aPiece ? 'não ' : ''}está ${rels}${extra}.`;
    return `Isto nunca acontece: ${aPiece ? np(A.tok, 'o') + ' estar' : 'haver ' + np(A.tok, 'o')} ${rels}${extra}.`;
  }

  // ---------- testes das pistas ----------
  // test(G, Q, o): G[o+casa] = peça, Q[o+peça] = casa.
  function rotate(w, h, k) { // 90º no sentido dos ponteiros
    const nk = new Array(w * h).fill('');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) nk[x * h + (h - 1 - y)] = k[y * w + x];
    return { w: h, h: w, k: nk };
  }
  function placements(c) {
    let forms = [{ w: c.w, h: c.h, k: c.k }];
    if (c.rot) {
      const seen = new Set([forms[0].w + ':' + forms[0].k.join(',')]);
      let f = forms[0];
      for (let r = 0; r < 3; r++) {
        f = rotate(f.w, f.h, f.k);
        const key = f.w + ':' + f.k.join(',');
        if (!seen.has(key)) { seen.add(key); forms.push(f); }
      }
    }
    const out = [];
    for (const f of forms) {
      for (let oy = 0; oy + f.h <= 3; oy++) for (let ox = 0; ox + f.w <= 3; ox++) {
        const pl = [];
        f.k.forEach((tok, i) => { if (tok) { const [kd, v] = tokParse(tok); pl.push((oy + ((i / f.w) | 0)) * 3 + ox + (i % f.w), kd, v); } });
        out.push(pl);
      }
    }
    return out;
  }

  function buildClue(c) {
    if (c.t === 'zone') {
      const m = zoneMask(c.z), p = c.p;
      return {
        text: textOf(c),
        test: c.neg ? (G, Q, o) => ((m >> Q[o + p]) & 1) === 0 : (G, Q, o) => ((m >> Q[o + p]) & 1) === 1,
      };
    }
    if (c.t === 'fix') {
      const pl = [];
      c.k.forEach((tok, cell) => { if (tok) { const [kd, v] = tokParse(tok); pl.push(cell, kd, v); } });
      const neg = !!c.neg;
      return {
        text: textOf(c),
        test: (G, Q, o) => {
          for (let i = 0; i < pl.length; i += 3) if (!matchK(G[o + pl[i]], pl[i + 1], pl[i + 2])) return neg;
          return !neg;
        },
      };
    }
    if (c.t === 'pat') {
      const pls = placements(c), neg = !!c.neg;
      return {
        text: textOf(c),
        test: (G, Q, o) => {
          for (let j = 0; j < pls.length; j++) {
            const pl = pls[j];
            let ok = true;
            for (let i = 0; i < pl.length; i += 3) if (!matchK(G[o + pl[i]], pl[i + 1], pl[i + 2])) { ok = false; break; }
            if (ok) return !neg;
          }
          return neg;
        },
      };
    }
    throw new Error('pista desconhecida: ' + c.t);
  }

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
  function weightedPick(rng, weights) {
    const ks = Object.keys(weights);
    let tot = 0;
    for (const k of ks) tot += weights[k];
    let r = rng() * tot;
    for (const k of ks) { r -= weights[k]; if (r < 0) return k; }
    return ks[ks.length - 1];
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

  // ---------- geradores de pistas ----------
  // Formas de desenhos soltos: dimensões e casas com ficha.
  const SHAPES = {
    pair: (rng) => (rng() < 0.5 ? { w: 2, h: 1, cells: [0, 1] } : { w: 1, h: 2, cells: [0, 1] }),
    diag: (rng) => ({ w: 2, h: 2, cells: rng() < 0.5 ? [0, 3] : [1, 2] }),
    gap: (rng) => (rng() < 0.5 ? { w: 3, h: 1, cells: [0, 2] } : { w: 1, h: 3, cells: [0, 2] }),
    ell: (rng) => { const cells = [0, 1, 2, 3]; cells.splice(ri(rng, 4), 1); return { w: 2, h: 2, cells }; },
  };
  function tokFor(rng, piece, mode) {
    const k = weightedPick(rng, mode);
    return k === 'p' ? 'p' + piece : k === 's' ? 's' + shapeOf(piece) : 'c' + colorOf(piece);
  }
  function randTok(rng, mode) {
    const k = weightedPick(rng, mode);
    return k + (k === 'p' ? ri(rng, 9) : ri(rng, 3));
  }
  // Um desenho verdadeiro tirado de uma zona da solução.
  function patFromSolution(rng, g, shapeName, rot, mode) {
    const s = SHAPES[shapeName](rng);
    const ox = ri(rng, 4 - s.w), oy = ri(rng, 4 - s.h);
    const k = new Array(s.w * s.h).fill('');
    for (const i of s.cells) k[i] = tokFor(rng, g[(oy + ((i / s.w) | 0)) * 3 + ox + (i % s.w)], mode);
    if (!k.some((t) => t[0] === 'p') && s.cells.length === 2 && k[s.cells[0]] === k[s.cells[1]] && rot) return null;
    return { t: 'pat', w: s.w, h: s.h, k, rot: !!rot };
  }
  // Um desenho que NÃO aparece na solução.
  function patNeg(rng, g, q, shapeName, rot, mode) {
    for (let tries = 0; tries < 12; tries++) {
      const s = SHAPES[shapeName](rng);
      const k = new Array(s.w * s.h).fill('');
      for (const i of s.cells) k[i] = randTok(rng, mode);
      const ps = k.filter((t) => t[0] === 'p');
      if (new Set(ps).size !== ps.length) continue;
      const c = { t: 'pat', w: s.w, h: s.h, k, rot: !!rot, neg: true };
      if (buildClue(c).test(g, q, 0)) return c;
    }
    return null;
  }

  const GEN = {
    fixPiece: (rng, g, q) => { const p = ri(rng, 9), k = new Array(9).fill(''); k[q[p]] = 'p' + p; return { t: 'fix', k }; },
    fixAttr: (rng, g) => {
      const cell = ri(rng, 9), k = new Array(9).fill('');
      k[cell] = rng() < 0.5 ? 's' + shapeOf(g[cell]) : 'c' + colorOf(g[cell]);
      return { t: 'fix', k };
    },
    fixTwo: (rng, g) => {
      const [a, b] = shuffle(rng, [0, 1, 2, 3, 4, 5, 6, 7, 8]), k = new Array(9).fill('');
      for (const cell of [a, b]) k[cell] = rng() < 0.5 ? 's' + shapeOf(g[cell]) : 'c' + colorOf(g[cell]);
      return { t: 'fix', k };
    },
    fixNeg: (rng, g) => {
      const cell = ri(rng, 9), k = new Array(9).fill(''), r = rng();
      if (r < 0.4) k[cell] = 's' + pick(rng, [0, 1, 2].filter((v) => v !== shapeOf(g[cell])));
      else if (r < 0.8) k[cell] = 'c' + pick(rng, [0, 1, 2].filter((v) => v !== colorOf(g[cell])));
      else k[cell] = 'p' + pick(rng, [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((v) => v !== g[cell]));
      return { t: 'fix', k, neg: true };
    },
    zone: (rng, g, q) => {
      const p = ri(rng, 9), c = q[p], r = rng();
      let z;
      if (r < 0.4) z = { k: 'row', i: rowOf(c) };
      else if (r < 0.8) z = { k: 'col', i: colOf(c) };
      else z = c === 4 ? { k: 'row', i: 1 } : { k: (CORNER_MASK >> c) & 1 ? 'corner' : 'edge' };
      return { t: 'zone', p, z };
    },
    zoneNeg: (rng, g, q) => {
      const p = ri(rng, 9);
      const opts = [0, 1, 2].map((i) => ({ k: 'row', i })).concat([0, 1, 2].map((i) => ({ k: 'col', i })), [{ k: 'corner' }, { k: 'edge' }]);
      return { t: 'zone', p, z: pick(rng, opts.filter((z) => !((zoneMask(z) >> q[p]) & 1))), neg: true };
    },
    pair: (rng, g, q, cfg) => patFromSolution(rng, g, 'pair', false, cfg.tokens),
    pairRot: (rng, g, q, cfg) => patFromSolution(rng, g, 'pair', true, cfg.tokens),
    diag: (rng, g, q, cfg) => patFromSolution(rng, g, 'diag', false, cfg.tokens),
    diagRot: (rng, g, q, cfg) => patFromSolution(rng, g, 'diag', true, cfg.tokens),
    gap: (rng, g, q, cfg) => patFromSolution(rng, g, 'gap', rng() < 0.5, cfg.tokens),
    ell: (rng, g, q, cfg) => patFromSolution(rng, g, 'ell', rng() < 0.5, cfg.attrTokens),
    pairNeg: (rng, g, q, cfg) => patNeg(rng, g, q, 'pair', rng() < 0.6, cfg.tokens),
    diagNeg: (rng, g, q, cfg) => patNeg(rng, g, q, 'diag', true, cfg.tokens),
  };

  // ---------- dificuldades ----------
  // tokens: que fichas usar nos desenhos (p = peça exata, s = só forma, c = só cor)
  const DIFFS = {
    facil: {
      name: 'Fácil', sample: 8, minimize: false,
      tokens: { p: 1 }, attrTokens: { p: 2, s: 1, c: 1 },
      weights: { fixPiece: 3, zone: 3, pair: 5, fixAttr: 1 },
    },
    medio: {
      name: 'Médio', sample: 5, minimize: true,
      tokens: { p: 5, s: 1, c: 1 }, attrTokens: { p: 2, s: 1, c: 1 },
      weights: { fixPiece: 1, fixAttr: 2, zone: 2, zoneNeg: 1, pair: 4, pairRot: 2, diag: 1, gap: 1, pairNeg: 1 },
    },
    dificil: {
      name: 'Difícil', sample: 4, minimize: true,
      tokens: { p: 3, s: 1, c: 1 }, attrTokens: { p: 1, s: 1, c: 1 },
      weights: { fixAttr: 2, fixNeg: 1, zone: 1, zoneNeg: 2, pair: 2, pairRot: 3, diag: 1, diagRot: 2, gap: 1, ell: 1, pairNeg: 2, diagNeg: 1 },
    },
    mestre: {
      name: 'Mestre', sample: 3, minimize: true,
      tokens: { p: 2, s: 1, c: 1 }, attrTokens: { p: 1, s: 1, c: 1 },
      weights: { fixAttr: 2, fixTwo: 1, fixNeg: 2, zoneNeg: 2, pairRot: 3, diagRot: 2, gap: 1, ell: 2, pairNeg: 3, diagNeg: 2 },
    },
  };

  // Bitset (sobre as 9! disposições) das que satisfazem cada pista.
  function clueBitsets(clues) {
    const W = NPERM / 32;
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
      while (x) { x &= x - 1; if (++n >= limit) return n; }
    }
    return n;
  }

  const ORDER = { fix: 0, zone: 1, pat: 2 };
  const sortKey = (c) => (c.neg ? 10 : 0) + ORDER[c.t] + (c.t === 'pat' && c.rot ? 0.5 : 0);

  function tryGenerate(cfg, rng) {
    const g = shuffle(rng, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const q = new Array(9);
    g.forEach((p, c) => (q[p] = c));

    let surv = null, survN = NPERM;
    const chosen = [], keys = new Set();
    let stall = 0;
    const limit = cfg.minimize ? MAX_CLUES + 4 : MAX_CLUES;

    while (survN > 1 && chosen.length < limit && stall < 20) {
      const cands = [];
      for (let tries = 0; cands.length < cfg.sample && tries < 80; tries++) {
        const params = GEN[weightedPick(rng, cfg.weights)](rng, g, q, cfg);
        if (!params) continue;
        const key = JSON.stringify(params);
        if (keys.has(key) || cands.some((c) => c.key === key)) continue;
        cands.push({ params, key, test: buildClue(params).test, cnt: 0 });
      }
      const nC = cands.length;
      if (surv === null) {
        for (let k = 0, o = 0; k < NPERM; k++, o += 9)
          for (let j = 0; j < nC; j++) if (cands[j].test(PG, PQ, o)) cands[j].cnt++;
      } else {
        for (let i = 0; i < survN; i++) {
          const o = surv[i] * 9;
          for (let j = 0; j < nC; j++) if (cands[j].test(PG, PQ, o)) cands[j].cnt++;
        }
      }
      const useful = cands.filter((c) => c.cnt < survN);
      if (!useful.length) { stall++; continue; }
      const best = useful.reduce((a, b) => (b.cnt < a.cnt ? b : a)); // a que mais reduz

      chosen.push(best);
      keys.add(best.key);
      const t = best.test, next = new Int32Array(best.cnt);
      let n = 0;
      if (surv === null) { for (let k = 0; k < NPERM; k++) if (t(PG, PQ, k * 9)) next[n++] = k; }
      else for (let i = 0; i < survN; i++) if (t(PG, PQ, surv[i] * 9)) next[n++] = surv[i];
      surv = next;
      survN = n;
    }
    if (survN !== 1) return null;

    let clues = chosen;
    if (cfg.minimize || clues.length > MAX_CLUES) {
      const bs = clueBitsets(clues);
      let keep = clues.map((_, i) => i);
      for (const i of shuffle(rng, keep.slice())) {
        const without = keep.filter((x) => x !== i);
        if (countAnd(bs, without, 2) === 1) keep = without;
      }
      clues = keep.map((i) => clues[i]);
    }
    if (clues.length > MAX_CLUES) return null;
    const params = clues.map((c) => c.params);
    params.sort((a, b) => sortKey(a) - sortKey(b));
    return { solution: g, clues: params };
  }

  const cache = new Map();
  function generate(diff, level) {
    const id = diff + '#' + level;
    if (cache.has(id)) return cache.get(id);
    perms();
    const cfg = DIFFS[diff];
    const rng = mulberry32(hashStr('galo-logico-2|' + diff + '|' + level));
    let res = null;
    for (let attempt = 0; !res && attempt < 80; attempt++) res = tryGenerate(cfg, rng);
    if (!res) throw new Error('não foi possível gerar o puzzle');
    const puzzle = hydrate({ diff, level, solution: res.solution, clues: res.clues });
    cache.set(id, puzzle);
    return puzzle;
  }

  function hydrate(d) {
    return {
      diff: d.diff, level: d.level, solution: d.solution.slice(),
      clues: d.clues.map((params) => { const b = buildClue(params); return { params, text: b.text, test: b.test }; }),
    };
  }
  const serialize = (pz) => ({ diff: pz.diff, level: pz.level, solution: pz.solution, clues: pz.clues.map((c) => c.params) });

  // ---------- verificação ----------
  function posOf(grid) { const q = new Array(9).fill(-1); grid.forEach((p, c) => { if (p >= 0) q[p] = c; }); return q; }

  function failing(puzzle, grid) {
    const q = posOf(grid);
    return puzzle.clues.map((c, i) => (c.test(grid, q, 0) ? -1 : i)).filter((i) => i >= 0);
  }

  // Tabuleiro parcial: 'ok' (cumprida em qualquer caso), 'bad' (já impossível) ou 'open'.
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

  function countSolutions(puzzle, limit = 2) {
    perms();
    let n = 0;
    for (let k = 0, o = 0; k < NPERM; k++, o += 9) {
      if (puzzle.clues.every((c) => c.test(PG, PQ, o)) && ++n >= limit) break;
    }
    return n;
  }

  return {
    DIFFS, MAX_CLUES, SHAPE, SHAPE_PL, COLOR_M, COLOR_F, COLOR_FPL,
    shapeOf, colorOf, pieceName, plainText, zoneMask, buildClue,
    generate, hydrate, serialize, failing, clueStatus, countSolutions,
  };
});
