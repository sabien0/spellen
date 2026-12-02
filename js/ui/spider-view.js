// Spider play screen: tableau, done piles, stock, Ongedaan / Hint / Nieuw spel,
// tap and drag moves, the card-by-card completion animation and the finish card.
import { requestPuzzle } from '../core/session.js';
import { buzz, flash } from '../core/feedback.js';
import { load, save, remove } from '../core/storage.js';
import { apply, canDeal, isWon, runStart } from '../games/spider/rules.js';
import { hint, positionKey } from '../games/spider/solver.js';
import { findGame } from '../games/registry.js';
import { icon } from './icons.js';
import { goBack } from './nav.js';
import { levelNames } from './levels.js';
import { measure, renderTableau, renderDone, renderStock } from './spider-render.js';

export const HISTORY_CAP = 500;
export const NO_HINT = 'Geen zinvolle zet meer. Gebruik Ongedaan.';
const KEY = 'spel:spider';
const CONFIRM_NEW = 'Dit spel stoppen en een nieuw spel beginnen?';
const GEN_ERROR = 'Er ging iets mis bij het schudden van de kaarten.';
const LOADING = `
  <div class="loading" role="status">
    <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
    <p>Kaarten worden geschud…</p>
  </div>`;
const CARD_STEP_MS = 60; // completed run: per card
const FLY_MS = 220; // one card flying to the done pile (css/app.css)
const DRAG_START_PX = 8;

const prefersReducedMotion = () => typeof globalThis.matchMedia === 'function'
  && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

function canPlace(state, from, index, to) {
  if (from === to) return false;
  const target = state.columns[to];
  const top = target[target.length - 1];
  return !top || (top.up && top.rank === state.columns[from][index].rank + 1);
}

// Whether the run starting at columns[from][index] may be dropped on column `to`.
// Safe for stale indexes (a press that began before the state changed).
export function canDrop(state, from, index, to) {
  const source = state.columns[from];
  if (!source || !state.columns[to] || index < runStart(source) || index >= source.length) return false;
  return canPlace(state, from, index, to);
}

// Lexicographic comparison of two equally long number arrays.
function compareScores(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

// Best destination for the run starting at columns[from][index], or null when the card
// cannot move: same suit first, then the longest resulting run, then a non-empty column.
export function bestMove(state, from, index) {
  const source = state.columns[from];
  if (!source || index < runStart(source) || index >= source.length) return null;
  const moving = source.slice(index);
  let best = null;
  let bestScore = null;
  for (let to = 0; to < state.columns.length; to++) {
    if (!canPlace(state, from, index, to)) continue;
    const target = state.columns[to];
    const top = target[target.length - 1];
    const joined = [...target, ...moving];
    const score = [top && top.suit === moving[0].suit ? 1 : 0, joined.length - runStart(joined), top ? 1 : 0];
    if (!bestScore || compareScores(score, bestScore) > 0) { best = { type: 'move', from, index, to }; bestScore = score; }
  }
  return best;
}

export function pushHistory(history, state) {
  const next = [...history, state];
  return next.length > HISTORY_CAP ? next.slice(next.length - HISTORY_CAP) : next;
}

// What to show while completed runs leave the table: the columns as they were right after
// the move (runs still in place, nothing flipped yet), and per run its column and length.
export function removalDisplay(prev, move, result) {
  const after = result.state;
  const columns = after.columns.slice();
  for (const c of result.completed) {
    columns[c] = move.type === 'deal'
      ? [...prev.columns[c], { ...prev.stock[c], up: true }]
      : [...prev.columns[c], ...prev.columns[move.from].slice(move.index)];
  }
  const runs = [];
  let k = prev.done.length;
  for (const c of result.completed) {
    for (let n = columns[c].length - after.columns[c].length; n >= 13; n -= 13) {
      runs.push({ column: c, count: 13, suit: after.done[k++] });
    }
  }
  return { state: { ...after, columns, done: prev.done }, runs };
}

// Saved form: every card is one integer, id * 2 + (face up ? 1 : 0). The id fixes rank
// and suit (js/games/spider/cards.js: id = set * 13 + rank - 1, suit = set % suits).
const DECK_SIZE = 104;
const encodeCard = (card) => card.id * 2 + (card.up ? 1 : 0);

function encodeState(s) {
  return { suits: s.suits, columns: s.columns.map((c) => c.map(encodeCard)), stock: s.stock.map(encodeCard), done: s.done.slice() };
}

export function encodeSave(level, state, history) {
  return { level, state: encodeState(state), history: history.map(encodeState) };
}

// Null for anything that is not a well-formed saved state (corrupt or old format).
function decodeState(e) {
  if (!e || typeof e !== 'object' || ![1, 2, 4].includes(e.suits)) return null;
  if (!Array.isArray(e.columns) || e.columns.length !== 10 || !e.columns.every(Array.isArray)) return null;
  if (!Array.isArray(e.stock) || !Array.isArray(e.done) || e.done.length > 8) return null;
  if (!e.done.every((suit) => Number.isInteger(suit) && suit >= 0 && suit < e.suits)) return null;
  const seen = new Set();
  const decodeCard = (n) => {
    if (!Number.isInteger(n) || n < 0 || n >= DECK_SIZE * 2) return null;
    const id = Math.floor(n / 2);
    if (seen.has(id)) return null;
    seen.add(id);
    return { rank: id % 13 + 1, suit: Math.floor(id / 13) % e.suits, up: n % 2 === 1, id };
  };
  const decodeList = (list) => {
    const out = list.map(decodeCard);
    return out.includes(null) ? null : out;
  };
  const columns = e.columns.map(decodeList);
  const stock = decodeList(e.stock);
  if (columns.includes(null) || !stock) return null;
  return { suits: e.suits, columns, stock, done: e.done.slice() };
}

export function restoreSaved(saved) {
  if (!saved || typeof saved !== 'object' || ![1, 2, 3].includes(saved.level)) return null;
  const state = decodeState(saved.state);
  if (!state) return null;
  const history = Array.isArray(saved.history) ? saved.history.map(decodeState) : [];
  if (history.includes(null)) return null;
  return { level: saved.level, state, history };
}

export function mountSpiderView(root) {
  const game = findGame('spider');
  const names = levelNames(game);
  let alive = true;
  let token = 0;
  const timers = new Set();
  let level = 1;
  let state = null;
  let history = [];
  let busy = false; // animation or finish: no input
  let message = '';
  let marks = {};
  let els = {};
  let view = null; // last renderTableau result
  let size = null;
  let press = null; // pointer state

  const later = (fn, ms) => {
    const t = setTimeout(() => { timers.delete(t); if (alive) fn(); }, ms);
    timers.add(t);
  };
  const clearTimers = () => { for (const t of timers) clearTimeout(t); timers.clear(); };
  const goHome = () => goBack();

  function header(withLevel) {
    const middle = withLevel
      ? `<span class="title"><h1 class="small">${game.name}</h1><span class="level">${names[level - 1]}</span></span>
         <button class="text-btn" type="button" data-new>Nieuw spel</button>`
      : `<h1 class="small">${game.name}</h1>`;
    return `
      <header class="topbar">
        <button class="icon-btn" type="button" data-back aria-label="Terug">${icon('back')}</button>
        ${middle}
      </header>`;
  }

  function setScreen(html) {
    token++;
    clearTimers();
    busy = false;
    press = null;
    root.innerHTML = html;
    root.querySelector('[data-back]').addEventListener('click', goHome);
  }

  function showPicker() {
    state = null;
    setScreen(`
      ${header(false)}
      <p class="lead">Kies een niveau</p>
      <div class="level-list">
        ${names.map((name, i) => `
          <button class="level-btn" type="button" data-level="${i + 1}">${name}</button>`).join('')}
      </div>`);
    root.querySelectorAll('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => start(Number(btn.dataset.level)));
    });
  }

  function start(lvl) {
    state = null;
    setScreen(`${header(false)}${LOADING}`);
    const mine = token;
    requestPuzzle('spider', lvl).then((dealt) => {
      if (!alive || mine !== token) return;
      level = lvl;
      play(dealt, []);
      persist();
    }, () => {
      if (!alive || mine !== token) return;
      setScreen(`${header(false)}<p class="message error">${GEN_ERROR}</p>`);
    });
  }

  const persist = () => save(KEY, encodeSave(level, state, history));

  function play(s, h) {
    state = s;
    history = h;
    message = '';
    marks = {};
    setScreen(`
      <div class="spider">
        ${header(true)}
        <div class="tableau"></div>
        <p class="hint-line" aria-live="polite"></p>
        <div class="spider-bar">
          <div class="done-piles" aria-label="Afgelegde reeksen"></div>
          <button class="tool" type="button" data-act="undo">Ongedaan</button>
          <button class="tool" type="button" data-act="hint">Hint</button>
          <button class="stock" type="button"></button>
        </div>
      </div>`);
    els = {
      tableau: root.querySelector('.tableau'),
      line: root.querySelector('.hint-line'),
      done: root.querySelector('.done-piles'),
      stock: root.querySelector('.stock'),
    };
    root.querySelector('[data-new]').addEventListener('click', onNewGame);
    root.querySelector('[data-act="undo"]').addEventListener('click', onUndo);
    root.querySelector('[data-act="hint"]').addEventListener('click', onHint);
    els.stock.addEventListener('click', onDeal);
    els.tableau.addEventListener('pointerdown', onPointerDown);
    els.tableau.addEventListener('pointermove', onPointerMove);
    els.tableau.addEventListener('pointerup', onPointerUp);
    els.tableau.addEventListener('pointercancel', (e) => { if (press && e.pointerId === press.id) cancelDrag(); });
    paint();
    if (isWon(state)) onWin();
  }

  function paint(display = state) {
    size = measure(els.tableau);
    view = renderTableau(els.tableau, display, size, marks);
    renderDone(els.done, display.done);
    renderStock(els.stock, display.stock, marks.deal);
    els.line.textContent = message;
  }

  // ---- moves ----

  function doMove(move) {
    const prev = state;
    const result = apply(prev, move);
    history = pushHistory(history, prev);
    state = result.state;
    message = '';
    marks = {};
    persist();
    if (!result.completed.length) { paint(); return; }
    if (prefersReducedMotion()) {
      paint();
      buzz('tick');
      if (isWon(state)) onWin();
      return;
    }
    animateRuns(removalDisplay(prev, move, result));
  }

  // Completed runs leave the column card by card (top card first) for the done pile.
  function animateRuns({ state: display, runs }) {
    busy = true;
    const done = [...display.done];
    let t = 0;
    paint(display);
    const mine = token;
    runs.forEach((run) => {
      const colCards = view.cards[run.column];
      const slotIndex = done.length;
      done.push(run.suit);
      for (let i = 0; i < run.count; i++) {
        const el = colCards[colCards.length - 1 - i];
        later(() => { if (mine === token) fly(el, slotIndex); }, t);
        t += CARD_STEP_MS;
      }
      later(() => {
        if (mine !== token) return;
        renderDone(els.done, done.slice(0, slotIndex + 1));
      }, t + FLY_MS);
    });
    later(() => {
      if (mine !== token) return;
      busy = false;
      paint();
      if (isWon(state)) onWin();
    }, t + FLY_MS + 40);
  }

  function fly(el, slotIndex) {
    const slots = els.done.children;
    const slot = slots[Math.min(slotIndex, slots.length - 1)] || els.done;
    const from = el.getBoundingClientRect();
    const to = slot.getBoundingClientRect();
    el.classList.add('flying');
    el.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px)`;
    buzz('tick');
  }

  function onDeal() {
    if (busy || press || !state) return;
    const check = canDeal(state);
    if (!check.ok) {
      message = check.reason;
      marks = {};
      paint();
      return;
    }
    doMove({ type: 'deal' });
  }

  function onUndo() {
    if (busy || press || !history.length) return;
    state = history[history.length - 1];
    history = history.slice(0, -1);
    message = '';
    marks = {};
    persist();
    paint();
  }

  function onHint() {
    if (busy || press) return;
    const move = hint(state, { seen: history.map(positionKey) });
    message = '';
    if (!move) {
      message = NO_HINT;
      marks = {};
    } else if (move.type === 'deal') marks = { deal: true };
    else marks = { source: [move.from, move.index], target: move.to };
    paint();
  }

  // ---- pointer input: tap = best move, drag = move to the column under the finger ----

  function hitTest(e) {
    const box = els.tableau.getBoundingClientRect();
    const col = Math.floor((e.clientX - box.left) / (size.cardW + size.gap));
    if (col < 0 || col > 9) return null;
    const tops = view.tops[col];
    const y = e.clientY - box.top;
    let index = -1;
    for (let i = 0; i < tops.length; i++) if (tops[i] <= y) index = i;
    return { col, index };
  }

  function onPointerDown(e) {
    if (busy || press || !state) return;
    const hit = hitTest(e);
    if (!hit) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, ...hit, dragging: false };
    try { els.tableau.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }

  function dragged() {
    return press ? view.cards[press.col].slice(press.index) : [];
  }

  function onPointerMove(e) {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!press.dragging) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      const column = state.columns[press.col];
      if (press.index < 0 || press.index < runStart(column)) { press.dead = true; return; }
      press.dragging = true;
      dragged().forEach((el) => el.classList.add('dragging'));
    }
    dragged().forEach((el) => { el.style.transform = `translate(${dx}px, ${dy}px)`; });
  }

  function onPointerUp(e) {
    if (!press || e.pointerId !== press.id) return;
    const p = press;
    if (p.dragging) {
      const cards = dragged();
      press = null;
      const target = hitTest(e);
      if (target && canDrop(state, p.col, p.index, target.col)) {
        doMove({ type: 'move', from: p.col, index: p.index, to: target.col });
        return;
      }
      snapBack(cards);
      return;
    }
    press = null;
    if (p.dead || p.index < 0) return;
    const move = bestMove(state, p.col, p.index);
    if (move) doMove(move);
    else flash(view.cards[p.col].slice(p.index), 'shake');
  }

  function cancelDrag() {
    const cards = dragged();
    press = null;
    snapBack(cards);
  }

  // Snap the dragged cards back.
  function snapBack(cards) {
    cards.forEach((el) => {
      el.classList.remove('dragging');
      el.classList.add('snap');
      el.style.transform = '';
    });
    later(() => cards.forEach((el) => el.classList.remove('snap')), 250);
  }

  // ---- finish, new game ----

  function onWin() {
    busy = true;
    remove(KEY);
    buzz('win');
    const piles = [...els.done.children];
    if (prefersReducedMotion()) { showFinish(); return; }
    piles.forEach((el, i) => { el.style.animationDelay = `${i * 70}ms`; el.classList.add('bounce'); });
    later(showFinish, piles.length * 70 + 600);
  }

  function overlay(html, center) {
    const el = document.createElement('div');
    el.className = `overlay${center ? ' center' : ''}`;
    el.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${html}</div>`;
    root.append(el);
    return el;
  }

  function showFinish() {
    const el = overlay(`
      <h2>Gewonnen!</h2>
      <div class="panel-actions">
        <button class="primary" type="button" data-again>Nog een</button>
        <button type="button" data-home>Terug</button>
      </div>`, true);
    el.querySelector('[data-again]').addEventListener('click', () => start(level));
    el.querySelector('[data-home]').addEventListener('click', goHome);
  }

  function onNewGame() {
    if (busy || press) return;
    const stop = () => { remove(KEY); showPicker(); };
    if (!history.length) { stop(); return; }
    if (root.querySelector('.overlay')) return;
    const el = overlay(`
      <p>${CONFIRM_NEW}</p>
      <div class="panel-actions">
        <button class="primary" type="button" data-yes>Ja</button>
        <button type="button" data-no>Nee</button>
      </div>`, false);
    el.querySelector('[data-yes]').addEventListener('click', stop);
    el.querySelector('[data-no]').addEventListener('click', () => el.remove());
    el.addEventListener('click', (ev) => { if (ev.target === el) el.remove(); });
  }

  // Re-layout when the screen size changes (rotation, address bar).
  const onResize = () => { if (state && els.tableau && !busy && !press && els.tableau.isConnected) paint(); };
  globalThis.addEventListener('resize', onResize);

  // Resume a saved game; a save that cannot be restored or painted falls back to the picker.
  const saved = load(KEY, null);
  let resumed = false;
  try {
    const restored = restoreSaved(saved);
    if (restored) {
      level = restored.level;
      play(restored.state, restored.history);
      resumed = true;
    }
  } catch { /* corrupt save */ }
  if (!resumed) {
    if (saved) remove(KEY);
    showPicker();
  }

  return {
    destroy() {
      alive = false;
      token++;
      clearTimers();
      globalThis.removeEventListener('resize', onResize);
    },
  };
}
