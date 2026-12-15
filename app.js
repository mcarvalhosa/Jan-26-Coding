/* Galo Lógico: interface. */
(() => {
  'use strict';
  const L = window.Logic;
  const DIFF_KEYS = ['facil', 'medio', 'dificil', 'mestre'];
  const FILL = ['#e5484d', '#3b7be0', '#f5c400'];
  const STROKE = ['#9f2227', '#1d4c9a', '#a07c00'];
  const STORE = 'galo-logico-v1';
  const PZ_PREFIX = 'galo-logico-pz1:';

  const $ = (id) => document.getElementById(id);
  const els = {
    diffs: $('diffs'), levelText: $('level-text'), prev: $('btn-prev'), next: $('btn-next'), timer: $('timer'),
    board: $('board'), tray: $('tray'), clues: $('clues'), toast: $('toast'),
    solvedBar: $('solved-bar'), solvedText: $('solved-text'),
  };

  // ---------- estado guardado ----------
  function defaults() {
    const per = (v) => Object.fromEntries(DIFF_KEYS.map((k) => [k, typeof v === 'function' ? v() : v]));
    return { diff: 'facil', level: per(1), solved: per(() => []), best: {}, boards: {}, times: {}, struck: {}, hints: {}, assist: false, big: false, seenRules: false };
  }
  function load() {
    try {
      const d = defaults(), s = JSON.parse(localStorage.getItem(STORE) || '{}');
      for (const k of Object.keys(s)) {
        if (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) d[k] = Object.assign(d[k], s[k]);
        else d[k] = s[k];
      }
      return d;
    } catch (e) { return defaults(); }
  }
  let S = load();
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* cheio */ } };

  // ---------- desenho das peças ----------
  function shapePath(s) {
    if (s === 0) return '<circle cx="50" cy="50" r="39"/>';
    if (s === 1) return '<path d="M50 9 L93 87 L7 87 Z"/>';
    return '<rect x="12" y="12" width="76" height="76" rx="9"/>';
  }
  function pieceSVG(p) {
    const s = L.shapeOf(p), c = L.colorOf(p);
    return `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="${FILL[c]}" stroke="${STROKE[c]}" stroke-width="6" stroke-linejoin="round">${shapePath(s)}</g></svg>`;
  }
  const shapeIcon = (s) => `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="#cfd3da" stroke="#4a5160" stroke-width="8" stroke-linejoin="round">${shapePath(s)}</g></svg>`;
  const colorIcon = (c) => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 8 L90 50 L50 92 L10 50 Z" fill="${FILL[c]}" stroke="${STROKE[c]}" stroke-width="7" stroke-linejoin="round"/></svg>`;

  function richText(t) {
    return t.replace(/⟦(\w):(\d)⟧/g, (_, k, i) => {
      i = +i;
      switch (k) {
        case 'p': return `<span class="ref">${pieceSVG(i)}<b>${L.pieceName(i)}</b></span>`;
        case 's': return `<span class="ref">${shapeIcon(i)}${L.SHAPE[i]}</span>`;
        case 'S': return `<span class="ref">${shapeIcon(i)}${L.SHAPE_PL[i]}</span>`;
        case 'c': return `<span class="ref">${colorIcon(i)}${L.COLOR_F[i]}</span>`;
        case 'C': return `<span class="ref">${colorIcon(i)}${L.COLOR_FPL[i]}</span>`;
      }
      return '';
    });
  }
  const miniGrid = (mask) => `<span class="mini" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => `<i class="${(mask >> c) & 1 ? 'on' : ''}"></i>`).join('')}</span>`;
  const fmtTime = (sec) => { sec = Math.floor(sec); const m = Math.floor(sec / 60), s = sec % 60; return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

  // ---------- puzzles (gerados num worker, guardados em cache) ----------
  const pzCache = new Map();
  let worker = null, reqId = 0;
  const pending = new Map();
  try {
    worker = new Worker('worker.js');
    worker.onmessage = (e) => {
      const { id, puzzle, error } = e.data, p = pending.get(id);
      pending.delete(id);
      if (p) error ? p.fallback() : p.done(puzzle);
    };
    worker.onerror = () => { worker = null; const ps = [...pending.values()]; pending.clear(); ps.forEach((p) => p.fallback()); };
  } catch (e) { worker = null; }

  function getPuzzle(diff, level) {
    const key = diff + ':' + level;
    if (pzCache.has(key)) return pzCache.get(key);
    const pr = new Promise((resolve, reject) => {
      try {
        const stored = localStorage.getItem(PZ_PREFIX + key);
        if (stored) return resolve(L.hydrate(JSON.parse(stored)));
      } catch (e) { /* ignora */ }
      const done = (ser) => {
        try { localStorage.setItem(PZ_PREFIX + key, JSON.stringify(ser)); } catch (e) { /* ignora */ }
        resolve(L.hydrate(ser));
      };
      const fallback = () => setTimeout(() => {
        try { done(L.serialize(L.generate(diff, level))); } catch (err) { reject(err); }
      }, 30);
      if (!worker) return fallback();
      const id = ++reqId;
      pending.set(id, { done, fallback });
      worker.postMessage({ id, diff, level });
    });
    pzCache.set(key, pr);
    pr.catch(() => pzCache.delete(key));
    return pr;
  }

  // ---------- estado do jogo ----------
  let pz = null, curKey = null, grid = new Array(9).fill(-1), sel = -1, won = false;
  let marks = null; // estados das pistas a mostrar: null ou array 'ok'|'bad'|'open'
  let loadToken = 0, tStart = null;

  const elapsed = () => (S.times[curKey] || 0) + (tStart !== null ? (Date.now() - tStart) / 1000 : 0);
  function pauseTimer() {
    if (tStart !== null && curKey) { S.times[curKey] = (S.times[curKey] || 0) + (Date.now() - tStart) / 1000; tStart = null; save(); }
  }
  function resumeTimer() { if (tStart === null && pz && !won && !document.hidden) tStart = Date.now(); }
  setInterval(() => { if (pz) els.timer.textContent = fmtTime(elapsed()); }, 500);
  document.addEventListener('visibilitychange', () => (document.hidden ? pauseTimer() : resumeTimer()));
  window.addEventListener('pagehide', pauseTimer);

  const isSolved = (d, l) => (S.solved[d] || []).includes(l);

  async function startLevel(diff, level) {
    pauseTimer();
    const token = ++loadToken;
    S.diff = diff; S.level[diff] = level; save();
    pz = null; curKey = null; sel = -1; marks = null; won = false;
    renderHeader();
    els.clues.innerHTML = '<li class="loading">A preparar o puzzle…</li>';
    els.board.innerHTML = ''; els.tray.innerHTML = ''; els.solvedBar.hidden = true;
    els.timer.textContent = '0:00';
    let p;
    try { p = await getPuzzle(diff, level); } catch (e) {
      if (token === loadToken) els.clues.innerHTML = '<li class="loading">Não foi possível gerar este nível. Experimenta outro.</li>';
      return;
    }
    if (token !== loadToken) return;
    pz = p; curKey = diff + ':' + level;
    const saved = S.boards[curKey];
    grid = Array.isArray(saved) && saved.length === 9 ? saved.slice() : new Array(9).fill(-1);
    won = isSolved(diff, level) && grid.every((x) => x >= 0) && L.failing(pz, grid).length === 0;
    if (S.assist) marks = L.clueStatus(pz, grid);
    renderAll();
    resumeTimer();
    // prepara já o nível seguinte
    getPuzzle(diff, level + 1).catch(() => {});
  }

  // ---------- desenho ----------
  function renderHeader() {
    els.diffs.innerHTML = DIFF_KEYS.map((k) => `<button data-diff="${k}" class="${k === S.diff ? 'on' : ''}">${L.DIFFS[k].name}</button>`).join('');
    const lv = S.level[S.diff];
    els.levelText.innerHTML = `Nível ${lv}${isSolved(S.diff, lv) ? '<span class="tick">✓</span>' : ''}`;
    els.prev.disabled = lv <= 1;
  }
  function renderClues() {
    if (!pz) return;
    const struck = new Set(S.struck[curKey] || []);
    els.clues.innerHTML = pz.clues.map((c, i) => {
      const st = marks ? marks[i] : 'open';
      const cls = ['clue', struck.has(i) ? 'struck' : '', st === 'bad' ? 'bad' : '', st === 'ok' && S.assist ? 'ok' : ''].join(' ');
      const state = st === 'bad' ? '✗' : st === 'ok' && S.assist ? '✓' : '';
      return `<li class="${cls}" data-clue="${i}"><span class="num">${i + 1}</span><span class="txt">${richText(c.text)}</span>${c.mask ? miniGrid(c.mask) : ''}<span class="state">${state}</span></li>`;
    }).join('');
  }
  function renderBoard() {
    els.board.classList.toggle('won', won);
    els.board.innerHTML = grid.map((p, c) => {
      const target = sel >= 0 && !won && p < 0 ? ' target' : '';
      const inner = p >= 0 ? `<div class="piece${p === sel ? ' sel' : ''}" data-piece="${p}" aria-label="${L.pieceName(p)}">${pieceSVG(p)}</div>` : '';
      return `<div class="cell${target}" data-cell="${c}" aria-label="casa ${c + 1}">${inner}</div>`;
    }).join('');
  }
  function renderTray() {
    const onBoard = new Set(grid.filter((x) => x >= 0));
    const order = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    els.tray.innerHTML = order.map((p) => onBoard.has(p)
      ? `<div class="slot"><div class="ghost">${pieceSVG(p)}</div></div>`
      : `<div class="slot"><div class="piece${p === sel ? ' sel' : ''}" data-piece="${p}" aria-label="${L.pieceName(p)}">${pieceSVG(p)}</div></div>`).join('');
  }
  function renderSolved() {
    els.solvedBar.hidden = !won;
    document.querySelector('.actions').hidden = won;
    if (won) {
      const best = S.best[curKey];
      els.solvedText.textContent = best ? `Resolvido em ${fmtTime(best.t)}${best.h ? ` (${best.h} ajuda${best.h > 1 ? 's' : ''})` : ''}` : 'Resolvido!';
    }
  }
  function renderAll() { renderHeader(); renderClues(); renderBoard(); renderTray(); renderSolved(); }

  // ---------- jogadas ----------
  function commit() {
    S.boards[curKey] = grid.slice();
    save();
    marks = S.assist ? L.clueStatus(pz, grid) : null;
    if (grid.every((x) => x >= 0)) {
      const fails = L.failing(pz, grid);
      if (!fails.length) return win();
      marks = marks || pz.clues.map(() => 'open');
      fails.forEach((i) => (marks[i] = 'bad'));
      toast(fails.length === 1 ? 'Ainda não: há 1 pista que não se cumpre.' : `Ainda não: há ${fails.length} pistas que não se cumprem.`);
    }
    renderClues(); renderBoard(); renderTray();
  }
  function placePiece(p, c) {
    const from = grid.indexOf(p), occ = grid[c];
    sel = -1;
    if (from === c) { renderBoard(); renderTray(); return; }
    if (from >= 0) grid[from] = occ; // troca (ou fica vazia se occ = -1)
    grid[c] = p;
    commit();
  }
  function returnToTray(p) {
    const from = grid.indexOf(p);
    sel = -1;
    if (from >= 0) { grid[from] = -1; commit(); } else { renderBoard(); renderTray(); }
  }
  function tapPiece(p) {
    if (won) return;
    if (sel === p) sel = -1;
    else if (sel >= 0 && grid.indexOf(p) >= 0) return placePiece(sel, grid.indexOf(p));
    else sel = p;
    renderBoard(); renderTray();
  }

  function win() {
    won = true; sel = -1;
    pauseTimer();
    const t = S.times[curKey] || 0, h = S.hints[curKey] || 0;
    const list = S.solved[S.diff] || (S.solved[S.diff] = []);
    if (!list.includes(pz.level)) list.push(pz.level);
    const prev = S.best[curKey];
    if (!prev || t < prev.t) S.best[curKey] = { t, h };
    save();
    marks = pz.clues.map(() => 'ok');
    renderAll();
    $('win-text').textContent = `Resolveste o nível ${pz.level} (${L.DIFFS[pz.diff].name}) em ${fmtTime(t)}${h ? `, com ${h} ajuda${h > 1 ? 's' : ''}` : ''}.`;
    $('win-shapes').innerHTML = [0, 4, 8].map(pieceSVG).join('');
    setTimeout(() => $('dlg-win').showModal(), 450);
  }

  // ---------- toques e arrastar ----------
  let drag = null;
  function onPointerDown(e) {
    const el = e.target.closest('[data-piece]');
    if (!el || won || !pz || (e.button !== undefined && e.button > 0)) return;
    e.preventDefault();
    drag = { p: +el.dataset.piece, x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, ghost: null, src: el, over: null };
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }
  function dropTarget(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    return el.closest('.cell') || el.closest('#tray');
  }
  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && dx * dx + dy * dy > 64) {
      drag.moved = true;
      const size = els.board.querySelector('.cell').getBoundingClientRect().width * 0.8;
      const g = document.createElement('div');
      g.className = 'drag-ghost';
      g.style.width = g.style.height = size + 'px';
      g.innerHTML = pieceSVG(drag.p);
      document.body.appendChild(g);
      drag.ghost = g;
      drag.src.classList.add('lifted');
    }
    if (drag.moved) {
      drag.ghost.style.left = e.clientX + 'px';
      drag.ghost.style.top = e.clientY - 12 + 'px';
      const t = dropTarget(e.clientX, e.clientY);
      if (t !== drag.over) {
        if (drag.over) drag.over.classList.remove('drop');
        if (t) t.classList.add('drop');
        drag.over = t;
      }
    }
  }
  function endDrag() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    if (drag && drag.ghost) drag.ghost.remove();
    if (drag && drag.over) drag.over.classList.remove('drop');
  }
  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    endDrag();
    drag = null;
    if (!d.moved) return tapPiece(d.p);
    const t = dropTarget(e.clientX, e.clientY);
    if (t && t.classList.contains('cell')) placePiece(d.p, +t.dataset.cell);
    else if (t && t.id === 'tray') returnToTray(d.p);
    else { sel = -1; renderBoard(); renderTray(); }
  }
  function onPointerCancel() { endDrag(); drag = null; renderBoard(); renderTray(); }

  els.board.addEventListener('pointerdown', onPointerDown);
  els.tray.addEventListener('pointerdown', onPointerDown);
  // Toques em casas vazias e no fundo da bandeja (as peças tratam-se em onPointerDown/Up).
  els.board.addEventListener('pointerup', (e) => {
    if (drag || won || !pz || e.target.closest('[data-piece]')) return;
    const cell = e.target.closest('.cell');
    if (cell && sel >= 0) placePiece(sel, +cell.dataset.cell);
  });
  els.tray.addEventListener('pointerup', (e) => {
    if (drag || won || !pz || e.target.closest('[data-piece]')) return;
    if (sel >= 0 && grid.indexOf(sel) >= 0) returnToTray(sel);
  });
  els.clues.addEventListener('click', (e) => {
    const li = e.target.closest('[data-clue]');
    if (!li || !curKey) return;
    const i = +li.dataset.clue, set = new Set(S.struck[curKey] || []);
    set.has(i) ? set.delete(i) : set.add(i);
    S.struck[curKey] = [...set];
    save();
    li.classList.toggle('struck');
  });

  // ---------- botões ----------
  els.diffs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-diff]');
    if (b && b.dataset.diff !== S.diff) startLevel(b.dataset.diff, S.level[b.dataset.diff] || 1);
  });
  els.prev.addEventListener('click', () => { const lv = S.level[S.diff]; if (lv > 1) startLevel(S.diff, lv - 1); });
  els.next.addEventListener('click', () => startLevel(S.diff, S.level[S.diff] + 1));
  $('btn-next2').addEventListener('click', () => startLevel(S.diff, S.level[S.diff] + 1));

  $('btn-clear').addEventListener('click', () => {
    if (!pz || won || grid.every((x) => x < 0)) return;
    grid = new Array(9).fill(-1); sel = -1;
    commit();
    toast('Tabuleiro limpo.');
  });
  $('btn-replay').addEventListener('click', () => {
    if (!pz) return;
    grid = new Array(9).fill(-1); sel = -1; won = false; marks = null;
    S.times[curKey] = 0; S.hints[curKey] = 0; S.struck[curKey] = [];
    S.boards[curKey] = grid.slice(); save();
    renderAll(); resumeTimer();
  });
  $('btn-check').addEventListener('click', () => {
    if (!pz || won) return;
    if (grid.every((x) => x < 0)) return toast('Ainda não puseste nenhuma peça.');
    const st = L.clueStatus(pz, grid);
    const bad = st.filter((x) => x === 'bad').length;
    marks = S.assist ? st : st.map((x) => (x === 'bad' ? 'bad' : 'open'));
    renderClues();
    toast(bad ? (bad === 1 ? 'Há 1 pista que já não se pode cumprir.' : `Há ${bad} pistas que já não se podem cumprir.`) : 'Até agora, nenhuma pista está a ser quebrada.');
  });
  $('btn-hint').addEventListener('click', () => {
    if (!pz || won) return;
    S.hints[curKey] = (S.hints[curKey] || 0) + 1;
    const wrong = grid.findIndex((p, c) => p >= 0 && p !== pz.solution[c]);
    if (wrong >= 0) {
      const p = grid[wrong];
      const el = els.board.querySelector(`[data-cell="${wrong}"] .piece`);
      if (el) el.classList.add('bad');
      toast(`O ${L.pieceName(p)} não estava no sítio certo. Voltou para a bandeja.`);
      setTimeout(() => { grid[wrong] = -1; sel = -1; commit(); }, 900);
      return;
    }
    const empty = grid.map((p, c) => (p < 0 ? c : -1)).filter((c) => c >= 0);
    if (!empty.length) return;
    const c = empty[Math.floor(Math.random() * empty.length)];
    sel = -1;
    grid[c] = pz.solution[c];
    commit();
    if (!won) {
      const cell = els.board.querySelector(`[data-cell="${c}"]`);
      if (cell) cell.classList.add('flash');
      toast(`Pus o ${L.pieceName(pz.solution[c])} no sítio certo.`);
    }
  });

  // ---------- diálogos ----------
  const dlg = (id) => $(id);
  $('btn-menu').addEventListener('click', () => {
    $('opt-big').checked = !!S.big; $('opt-assist').checked = !!S.assist;
    dlg('dlg-menu').showModal();
  });
  $('opt-big').addEventListener('change', (e) => { S.big = e.target.checked; save(); applyPrefs(); });
  $('opt-assist').addEventListener('change', (e) => {
    S.assist = e.target.checked; save();
    if (pz && !won) { marks = S.assist ? L.clueStatus(pz, grid) : null; renderClues(); }
  });
  $('btn-rules').addEventListener('click', () => { dlg('dlg-menu').close(); dlg('dlg-rules').showModal(); });
  $('btn-stats').addEventListener('click', () => {
    dlg('dlg-menu').close();
    const rows = DIFF_KEYS.map((k) => {
      const solved = S.solved[k] || [];
      const times = solved.map((l) => S.best[k + ':' + l]).filter(Boolean).map((b) => b.t);
      const best = times.length ? fmtTime(Math.min(...times)) : '–';
      const avg = times.length ? fmtTime(times.reduce((a, b) => a + b, 0) / times.length) : '–';
      return `<tr><th>${L.DIFFS[k].name}</th><td>${solved.length}</td><td>${best}</td><td>${avg}</td></tr>`;
    }).join('');
    $('stats-body').innerHTML = `<table class="stats-table"><tr><th></th><th>Resolvidos</th><th>Melhor</th><th>Média</th></tr>${rows}</table>`;
    dlg('dlg-stats').showModal();
  });
  $('btn-levels').addEventListener('click', () => {
    const solved = S.solved[S.diff] || [];
    const cur = S.level[S.diff];
    const max = Math.max(30, cur + 10, ...solved.map((x) => x + 10));
    $('levels-title').textContent = `Níveis: ${L.DIFFS[S.diff].name}`;
    $('level-grid').innerHTML = Array.from({ length: max }, (_, i) => i + 1)
      .map((l) => `<button type="button" data-level="${l}" class="${solved.includes(l) ? 'done' : ''} ${l === cur ? 'cur' : ''}">${l}</button>`).join('');
    dlg('dlg-levels').showModal();
  });
  $('level-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-level]');
    if (!b) return;
    dlg('dlg-levels').close();
    startLevel(S.diff, +b.dataset.level);
  });
  dlg('dlg-win').addEventListener('close', () => {
    if (dlg('dlg-win').returnValue === 'next') startLevel(S.diff, S.level[S.diff] + 1);
  });
  // fechar diálogos ao tocar fora
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  // ---------- diversos ----------
  let toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2800);
  }
  function applyPrefs() { document.documentElement.classList.toggle('big', !!S.big); }

  applyPrefs();
  startLevel(S.diff, S.level[S.diff] || 1);
  if (!S.seenRules) { S.seenRules = true; save(); dlg('dlg-rules').showModal(); }

  try {
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  } catch (e) { /* sem modo offline */ }
})();
