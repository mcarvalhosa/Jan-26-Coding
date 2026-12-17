/* Galo Lógico: interface. */
(() => {
  'use strict';
  const L = window.Logic;
  const DIFF_KEYS = ['facil', 'medio', 'dificil', 'mestre'];
  const FILL = ['#e5484d', '#3b7be0', '#f5c400'];
  const STROKE = ['#9f2227', '#1d4c9a', '#a07c00'];
  const STORE = 'galo-logico-v2';
  const PZ_PREFIX = 'galo-logico-pz2:';

  const $ = (id) => document.getElementById(id);
  const els = {
    levelText: $('level-text'), prev: $('btn-prev'), next: $('btn-next'), timer: $('timer'), pauseBtn: $('btn-pause'),
    board: $('board'), tray: $('tray'), clues: $('clues'), toast: $('toast'), play: $('play'),
    solvedBar: $('solved-bar'), solvedText: $('solved-text'), cover: $('pause-cover'),
  };

  // ---------- estado guardado ----------
  function defaults() {
    const per = (v) => Object.fromEntries(DIFF_KEYS.map((k) => [k, typeof v === 'function' ? v() : v]));
    return {
      diff: 'facil', level: per(1), solved: per(() => []), best: {}, boards: {}, times: {}, struck: {}, hints: {},
      assist: false, big: false, showText: false, showTimer: true, seenRules: false,
    };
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
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* cheio ou bloqueado */ } };

  // ---------- desenhos ----------
  function shapePath(s) {
    if (s === 0) return '<circle cx="50" cy="50" r="39"/>';
    if (s === 1) return '<path d="M50 9 L93 87 L7 87 Z"/>';
    return '<rect x="12" y="12" width="76" height="76" rx="9"/>';
  }
  const pieceSVG = (p) => `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="${FILL[L.colorOf(p)]}" stroke="${STROKE[L.colorOf(p)]}" stroke-width="6" stroke-linejoin="round">${shapePath(L.shapeOf(p))}</g></svg>`;
  // forma de qualquer cor: cinzenta
  const shapeSVG = (s) => `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="#c9ced6" stroke="#4d5462" stroke-width="7" stroke-linejoin="round">${shapePath(s)}</g></svg>`;
  // cor de qualquer forma: mancha de tinta
  const SPLAT = 'M50 8c6 0 7 11 13 12s13-8 17-3-4 12 0 17 15 4 15 11-12 7-14 13 7 13 2 17-13-3-18 1-5 16-12 16-8-13-14-14-12 9-17 4 3-13-1-18-15-3-15-11 12-6 13-12-8-12-3-16 12 2 17-2S44 8 50 8z';
  const colorSVG = (c) => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SPLAT}" fill="${FILL[c]}" stroke="${STROKE[c]}" stroke-width="4" stroke-linejoin="round"/></svg>`;
  const tokenSVG = (t) => (!t ? '' : t[0] === 'p' ? pieceSVG(+t[1]) : t[0] === 's' ? shapeSVG(+t[1]) : colorSVG(+t[1]));
  const ROT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.4-5.7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M20.5 3.5v5h-5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const NO_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#c62f2f"/><path d="M7.5 7.5l9 9M16.5 7.5l-9 9" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></svg>';

  function figure(c) {
    if (c.t === 'fix') {
      return `<div class="mb fixed">${c.k.map((t) => `<i class="${t ? 'tk' : ''}">${tokenSVG(t)}</i>`).join('')}</div>`;
    }
    if (c.t === 'zone') {
      const m = L.zoneMask(c.z);
      return `<div class="zonefig"><span class="zp">${pieceSVG(c.p)}</span><span class="arr">→</span><div class="mb fixed small">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<i class="${(m >> i) & 1 ? 'hl' : ''}"></i>`).join('')}</div></div>`;
    }
    return `<div class="mb loose" style="grid-template-columns:repeat(${c.w},var(--lc))">${c.k.map((t) => `<i class="${t ? 'tk' : 'any'}">${tokenSVG(t)}</i>`).join('')}</div>`;
  }
  function card(c, i, extra = '') {
    const b = (c.rot ? `<span class="badge rot">${ROT_SVG}</span>` : '') + (c.neg ? `<span class="badge no">${NO_SVG}</span>` : '');
    const badges = b ? `<span class="badges">${b}</span>` : '';
    return `<li class="card${c.neg ? ' neg' : ''}${extra}" data-clue="${i}" aria-label="${L.plainText(L.buildClue(c).text)}">
      ${i >= 0 ? `<span class="cnum">${i + 1}</span>` : ''}${badges}<div class="fig">${figure(c)}</div>
      <p class="ctext">${richText(L.buildClue(c).text)}</p></li>`;
  }
  function richText(t) {
    return t.replace(/⟦(\w):(\d)⟧/g, (_, k, i) => {
      i = +i;
      if (k === 'p') return `<span class="ref">${pieceSVG(i)}<b>${L.pieceName(i)}</b></span>`;
      if (k === 's') return `<span class="ref">${shapeSVG(i)}${L.SHAPE[i]}</span>`;
      return `<span class="ref">${colorSVG(i)}${L.COLOR_F[i]}</span>`;
    });
  }
  const fmtTime = (sec) => { sec = Math.floor(sec); const m = Math.floor(sec / 60), s = sec % 60; return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

  // ---------- puzzles (gerados num worker e guardados) ----------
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
  let pz = null, curKey = null, grid = new Array(9).fill(-1), sel = -1, won = false, paused = false;
  let marks = null;
  let loadToken = 0, tStart = null;

  const elapsed = () => (S.times[curKey] || 0) + (tStart !== null ? (Date.now() - tStart) / 1000 : 0);
  function pauseTimer() {
    if (tStart !== null && curKey) { S.times[curKey] = (S.times[curKey] || 0) + (Date.now() - tStart) / 1000; tStart = null; save(); }
  }
  // O tempo só conta depois da primeira peça posta, e nunca com um diálogo aberto.
  const started = () => !!curKey && ((S.times[curKey] || 0) > 0 || grid.some((x) => x >= 0));
  const dialogOpen = () => !!document.querySelector('dialog[open]');
  function resumeTimer() {
    if (tStart === null && pz && !won && !paused && !document.hidden && started() && !dialogOpen()) tStart = Date.now();
  }
  const showTime = () => { els.timer.textContent = pz ? fmtTime(elapsed()) : '0:00'; };
  setInterval(showTime, 500);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pauseTimer(); if (pz && !won && started()) setPaused(true); } else resumeTimer();
  });
  window.addEventListener('pagehide', pauseTimer);

  function setPaused(v) {
    paused = v && !!pz && !won;
    els.cover.hidden = !paused;
    els.play.classList.toggle('paused', paused);
    $('pause-icon').textContent = paused ? '▶' : '❚❚';
    els.pauseBtn.setAttribute('aria-label', paused ? 'Continuar' : 'Pausa');
    if (paused) pauseTimer(); else resumeTimer();
  }

  const isSolved = (d, l) => (S.solved[d] || []).includes(l);

  async function startLevel(diff, level) {
    pauseTimer();
    const token = ++loadToken;
    S.diff = diff; S.level[diff] = level; save();
    pz = null; curKey = null; sel = -1; marks = null; won = false;
    setPaused(false);
    renderHeader();
    els.clues.innerHTML = '<li class="loading">A preparar o puzzle…</li>';
    els.board.innerHTML = ''; els.tray.innerHTML = ''; els.solvedBar.hidden = true;
    showTime();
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
    getPuzzle(diff, level + 1).catch(() => {});
  }

  // ---------- desenhar ----------
  function renderHeader() {
    const lv = S.level[S.diff];
    els.levelText.innerHTML = `${L.DIFFS[S.diff].name} · Nível ${lv}${isSolved(S.diff, lv) ? '<span class="tick">✓</span>' : ''}`;
    els.prev.disabled = lv <= 1;
    els.pauseBtn.hidden = !S.showTimer;
  }
  function renderClues() {
    if (!pz) return;
    const struck = new Set(S.struck[curKey] || []);
    els.clues.classList.toggle('with-text', !!S.showText);
    els.clues.innerHTML = pz.clues.map((c, i) => {
      const st = marks ? marks[i] : 'open';
      const extra = (struck.has(i) ? ' struck' : '') + (st === 'bad' ? ' bad' : '') + (st === 'ok' && (S.assist || won) ? ' ok' : '');
      return card(c.params, i, extra);
    }).join('');
  }
  function renderBoard() {
    els.board.classList.toggle('won', won);
    els.board.innerHTML = grid.map((p, c) => {
      const target = sel >= 0 && !won && p < 0 ? ' target' : '';
      const inner = p >= 0 ? `<div class="piece${p === sel ? ' sel' : ''}" data-piece="${p}" aria-label="${L.pieceName(p)}">${pieceSVG(p)}</div>` : '';
      return `<div class="cell${target}" data-cell="${c}">${inner}</div>`;
    }).join('');
  }
  function renderTray() {
    const onBoard = new Set(grid.filter((x) => x >= 0));
    els.tray.innerHTML = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((p) => onBoard.has(p)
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
    resumeTimer(); // primeira peça: o tempo começa aqui
    marks = S.assist ? L.clueStatus(pz, grid) : null;
    if (grid.every((x) => x >= 0)) {
      const fails = L.failing(pz, grid);
      if (!fails.length) return win();
      marks = marks || pz.clues.map(() => 'open');
      fails.forEach((i) => (marks[i] = 'bad'));
      toast(fails.length === 1 ? 'Ainda não: há 1 carta que não se cumpre.' : `Ainda não: há ${fails.length} cartas que não se cumprem.`);
    }
    renderClues(); renderBoard(); renderTray();
  }
  function placePiece(p, c) {
    const from = grid.indexOf(p), occ = grid[c];
    sel = -1;
    if (from === c) { renderBoard(); renderTray(); return; }
    if (from >= 0) grid[from] = occ;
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
    $('win-text').textContent = `Resolveste o nível ${pz.level} (${L.DIFFS[pz.diff].name})${S.showTimer ? ` em ${fmtTime(t)}` : ''}${h ? `, com ${h} ajuda${h > 1 ? 's' : ''}` : ''}.`;
    $('win-shapes').innerHTML = [0, 4, 8].map(pieceSVG).join('');
    setTimeout(() => $('dlg-win').showModal(), 450);
  }

  // ---------- tocar e arrastar ----------
  let drag = null;
  function onPointerDown(e) {
    const el = e.target.closest('[data-piece]');
    if (!el || won || !pz || paused || (e.button !== undefined && e.button > 0)) return;
    e.preventDefault();
    drag = { p: +el.dataset.piece, x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, ghost: null, src: el, over: null };
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }
  function dropTarget(x, y) {
    const el = document.elementFromPoint(x, y);
    return el ? el.closest('.cell') || el.closest('#tray') : null;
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
  // toques em casas vazias e no fundo da bandeja
  els.board.addEventListener('pointerup', (e) => {
    if (drag || won || !pz || paused || e.target.closest('[data-piece]')) return;
    const cell = e.target.closest('.cell');
    if (cell && sel >= 0) placePiece(sel, +cell.dataset.cell);
  });
  els.tray.addEventListener('pointerup', (e) => {
    if (drag || won || !pz || paused || e.target.closest('[data-piece]')) return;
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
  els.prev.addEventListener('click', () => { const lv = S.level[S.diff]; if (lv > 1) startLevel(S.diff, lv - 1); });
  els.next.addEventListener('click', () => startLevel(S.diff, S.level[S.diff] + 1));
  $('btn-next2').addEventListener('click', () => startLevel(S.diff, S.level[S.diff] + 1));
  els.pauseBtn.addEventListener('click', () => setPaused(!paused));
  $('btn-resume').addEventListener('click', () => setPaused(false));

  $('btn-clear').addEventListener('click', () => {
    if (!pz || won || paused || grid.every((x) => x < 0)) return;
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
    if (!pz || won || paused) return;
    if (grid.every((x) => x < 0)) return toast('Ainda não puseste nenhuma peça.');
    const st = L.clueStatus(pz, grid);
    const bad = st.filter((x) => x === 'bad').length;
    marks = S.assist ? st : st.map((x) => (x === 'bad' ? 'bad' : 'open'));
    renderClues();
    toast(bad ? (bad === 1 ? 'Há 1 carta que já não se pode cumprir.' : `Há ${bad} cartas que já não se podem cumprir.`) : 'Até agora, nenhuma carta está a ser quebrada.');
  });
  $('btn-hint').addEventListener('click', () => {
    if (!pz || won || paused) return;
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
    $('opt-text').checked = !!S.showText; $('opt-timer').checked = !!S.showTimer;
    dlg('dlg-menu').showModal();
  });
  $('opt-big').addEventListener('change', (e) => { S.big = e.target.checked; save(); applyPrefs(); });
  $('opt-text').addEventListener('change', (e) => { S.showText = e.target.checked; save(); renderClues(); });
  $('opt-timer').addEventListener('change', (e) => { S.showTimer = e.target.checked; save(); renderHeader(); });
  $('opt-assist').addEventListener('change', (e) => {
    S.assist = e.target.checked; save();
    if (pz && !won) { marks = S.assist ? L.clueStatus(pz, grid) : null; renderClues(); }
  });
  $('btn-rules').addEventListener('click', () => { dlg('dlg-menu').close(); openRules(); });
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

  // escolher nível: separadores de dificuldade + grelha
  let pickDiff = S.diff;
  function renderLevelPicker() {
    $('diffs').innerHTML = DIFF_KEYS.map((k) => `<button type="button" data-diff="${k}" class="${k === pickDiff ? 'on' : ''}">${L.DIFFS[k].name}</button>`).join('');
    const solved = S.solved[pickDiff] || [];
    const cur = S.level[pickDiff];
    const max = Math.max(30, cur + 10, ...solved.map((x) => x + 10));
    $('level-grid').innerHTML = Array.from({ length: max }, (_, i) => i + 1)
      .map((l) => `<button type="button" data-level="${l}" class="${solved.includes(l) ? 'done' : ''} ${l === cur ? 'cur' : ''}">${l}</button>`).join('');
  }
  $('btn-levels').addEventListener('click', () => { pickDiff = S.diff; renderLevelPicker(); dlg('dlg-levels').showModal(); });
  $('diffs').addEventListener('click', (e) => { const b = e.target.closest('[data-diff]'); if (b) { pickDiff = b.dataset.diff; renderLevelPicker(); } });
  $('level-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-level]');
    if (!b) return;
    dlg('dlg-levels').close();
    startLevel(pickDiff, +b.dataset.level);
  });
  dlg('dlg-win').addEventListener('close', () => {
    if (dlg('dlg-win').returnValue === 'next') startLevel(S.diff, S.level[S.diff] + 1);
  });
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  // legenda das cartas (com cartas de exemplo desenhadas pelo mesmo código)
  const E = (k) => { const a = new Array(9).fill(''); Object.assign(a, k); return a; };
  const LEGEND = [
    [{ t: 'fix', k: E({ 4: 'p1' }) }, '<b>Tabuleiro com moldura escura</b>: posição exata. Aqui, o círculo azul está no centro.'],
    [{ t: 'fix', k: E({ 0: 's1' }) }, '<b>Forma cinzenta</b>: essa forma, de qualquer cor. Aqui, há um triângulo no canto de cima à esquerda.'],
    [{ t: 'fix', k: E({ 8: 'c2' }) }, '<b>Mancha de tinta</b>: uma peça dessa cor, de qualquer forma.'],
    [{ t: 'zone', p: 7, z: { k: 'row', i: 0 } }, '<b>Peça e zona verde</b>: a peça está algures na zona marcada.'],
    [{ t: 'pat', w: 2, h: 1, k: ['p0', 'p5'], rot: false }, '<b>Sem moldura</b>: as peças estão assim, lado a lado, em qualquer sítio do tabuleiro.'],
    [{ t: 'pat', w: 2, h: 2, k: ['p1', '', '', 's2'], rot: false }, '<b>Casa tracejada</b>: pode ter qualquer peça. Aqui, há um quadrado na diagonal abaixo e à direita do círculo azul.'],
    [{ t: 'pat', w: 2, h: 1, k: ['p6', 'p2'], rot: true }, '<b>⟳ Setas</b>: o desenho pode estar rodado (de lado, ao contrário ou na vertical).'],
    [{ t: 'pat', w: 2, h: 1, k: ['p4', 'c1'], rot: true, neg: true }, '<b>✗ vermelho</b>: isto nunca acontece. Aqui, o triângulo azul não tem nenhuma peça azul ao lado.'],
  ];
  function openRules() {
    $('legend').innerHTML = LEGEND.map(([c, txt]) => `<div class="lg-row"><ol class="cards">${card(c, -1)}</ol><p>${txt}</p></div>`).join('');
    dlg('dlg-rules').showModal();
  }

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
  // pausa o tempo enquanto houver um diálogo aberto
  document.querySelectorAll('dialog').forEach((d) => new MutationObserver(() => (d.open ? pauseTimer() : resumeTimer())).observe(d, { attributes: true, attributeFilter: ['open'] }));

  if (!S.seenRules) {
    S.seenRules = true; save();
    openRules();
    // na primeira vez, depois das regras, escolhe-se o nível
    dlg('dlg-rules').addEventListener('close', () => { pickDiff = S.diff; renderLevelPicker(); dlg('dlg-levels').showModal(); }, { once: true });
  }

  try {
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  } catch (e) { /* sem modo offline */ }
})();
