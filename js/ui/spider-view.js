// Spider play screen: tableau, done piles, stock, Ongedaan / Hint / Redden / Nieuw spel,
// tap and drag moves, the card-by-card completion animation and the finish card.
import { requestPuzzle } from '../core/session.js';
import { requestRescue } from '../core/rescue-request.js';
import { buzz, flash } from '../core/feedback.js';
import { load, save, remove } from '../core/storage.js';
import { apply, canDeal, isWon, runStart } from '../games/spider/rules.js';
import { hint, positionKey } from '../games/spider/solver.js';
import { planMoves } from '../games/spider/rescue.js';
import { levelDeal } from '../games/spider/level-deal.js';
import { findGame } from '../games/registry.js';
import { levelSeed, markSolved } from '../core/progress.js';
import { icon } from './icons.js';
import { goBack } from './nav.js';
import { levelLabel, levelNames } from './levels.js';
import { renderLevelSelect } from './level-select.js';
import { encodeSave, restoreSaved } from './spider-save.js';
import { columnAt, measure, renderTableau, renderDone, renderStock } from './spider-render.js';
import { dealOrder, elementsById, flip, measure as measureCards } from './spider-anim.js';

export { encodeSave, restoreSaved };
export const HISTORY_CAP = 500;
export const NO_HINT = 'Geen zinvolle zet meer. Gebruik Ongedaan of Redden.';
const KEY = 'spel:spider';
const CONFIRM_NEW = 'Dit spel stoppen en een nieuw spel beginnen?';
const RESCUE_FINE = 'Dit spel is nog te winnen. Hint wijst de weg.';
const RESCUE_DONE = 'Vanaf hier is het te winnen. Hint wijst de weg.';
const RESCUE_NONE = 'Geen weg naar winst gevonden. Kies via Nieuw spel een ander level.';
const RESCUE_ERROR = 'Er ging iets mis bij het zoeken.';
const GEN_ERROR = 'Er ging iets mis bij het schudden van de kaarten.';
const LOADING = `
  <div class="loading" role="status">
    <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
    <p>Kaarten worden geschud…</p>
  </div>`;
const CARD_STEP_MS = 60; // completed run: per card
const FLY_MS = 220; // one card flying to the done pile (css/app.css)
const GLIDE_MS = 200; // a moved card gliding to its new place
const DEAL_MS = 220; // a dealt card flying from the stock to its column
const DEAL_STEP_MS = 70; // between dealt cards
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

// The move of the hint on screen when one of its highlighted cards is tapped (the cards to
// move, or the top card they go to), else null.
export function hintedMove(marks, columns, col, index) {
  if (!marks.source) return null;
  const [from, first] = marks.source;
  const onSource = col === from && index >= first;
  const onTarget = col === marks.target && index === columns[col].length - 1;
  return onSource || onTarget ? { type: 'move', from, index: first, to: marks.target } : null;
}

export function rescueQuestion(steps) {
  return `${steps === 1 ? '1 zet' : `${steps} zetten`} teruggaan? Vanaf daar is dit spel nog te winnen.`;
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

export function mountSpiderView(root) {
  const game = findGame('spider');
  const names = levelNames(game);
  let alive = true;
  let token = 0;
  const timers = new Set();
  let level = 1;
  let levelNr = null; // null: a game from before numbered levels
  let state = null;
  let history = [];
  let busy = false; // animation or finish: no input
  let message = '';
  let marks = {};
  let els = {};
  let view = null; // last renderTableau result
  let shown = null; // the state last painted (view.cards matches its columns)
  let glide = null; // AbortController of a running move or deal animation
  let size = null;
  let press = null; // pointer state
  let route = null; // { start, moves }: the winning path found by Redden, kept in the save
  let plan = new Map(); // the same path as position -> move
  let stopRescue = null; // stops a running rescue search

  const later = (fn, ms) => {
    const t = setTimeout(() => { timers.delete(t); if (alive) fn(); }, ms);
    timers.add(t);
  };
  const clearTimers = () => { for (const t of timers) clearTimeout(t); timers.clear(); };
  const goHome = () => goBack();

  function header(withLevel) {
    const middle = withLevel
      ? `<span class="title"><h1 class="small">${game.name}</h1><span class="level">${levelLabel(names[level - 1], levelNr)}</span></span>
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
    stopGlide();
    cancelRescue();
    busy = false;
    press = null;
    root.innerHTML = html;
    root.querySelector('[data-back]')?.addEventListener('click', goHome);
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
      btn.addEventListener('click', () => showGrid(Number(btn.dataset.level)));
    });
  }

  function showGrid(lvl) {
    state = null;
    setScreen('');
    renderLevelSelect(root, { game, level: lvl, onPick: (nr) => pick(lvl, nr), onBack: showPicker });
  }

  // The saved game (if any) is kept until a level is picked: resume it, or confirm stopping it.
  function pick(lvl, nr) {
    const saved = restoreSaved(load(KEY, null));
    if (saved && saved.level === lvl && saved.levelNr === nr) {
      level = lvl;
      levelNr = nr;
      play(saved.state, saved.history, saved.route);
      return;
    }
    const go = () => { remove(KEY); start(lvl, nr); };
    if (!saved || !saved.history.length) go();
    else confirm(CONFIRM_NEW, go);
  }

  function start(lvl, nr) {
    state = null;
    setScreen(`${header(false)}${LOADING}`);
    const mine = token;
    const fixed = levelDeal(lvl, nr);
    const dealing = fixed ? Promise.resolve(fixed) : requestPuzzle('spider', lvl, levelSeed('spider', lvl, nr));
    dealing.then((dealt) => {
      if (!alive || mine !== token) return;
      level = lvl;
      levelNr = nr;
      play(dealt, []);
      persist();
    }, () => {
      if (!alive || mine !== token) return;
      setScreen(`${header(false)}<p class="message error">${GEN_ERROR}</p>`);
    });
  }

  const persist = () => save(KEY, encodeSave(level, state, history, levelNr, route));

  function setRoute(start, moves) {
    plan = planMoves(start, moves);
    route = { start, moves };
  }

  function play(s, h, savedRoute = null) {
    state = s;
    history = h;
    route = null;
    plan = new Map();
    if (savedRoute) {
      try { setRoute(savedRoute.start, savedRoute.moves); } catch { /* not a legal path: play on without */ }
    }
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
          <button class="tool" type="button" data-act="rescue">Redden</button>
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
    root.querySelector('[data-act="rescue"]').addEventListener('click', onRescue);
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
    shown = display;
    view = renderTableau(els.tableau, display, size, marks);
    renderDone(els.done, display.done);
    renderStock(els.stock, display.stock, marks.deal);
    els.line.textContent = message;
  }

  // ---- moves ----

  const stopGlide = () => { if (glide) glide.abort(); glide = null; };

  // Moves glide (FLIP) from where the cards were on screen; dealt cards fly from the stock one
  // by one. Completed runs then leave for the done pile. Undo stays instant.
  function doMove(move) {
    const prev = state;
    const motion = !prefersReducedMotion();
    const deal = move.type === 'deal';
    const stockCard = els.stock.querySelector('.sc');
    const before = !motion ? null : deal
      ? new Map(prev.stock.slice(0, 10).map((c) => [c.id, stockCard.getBoundingClientRect()]))
      : measureCards(elementsById(shown.columns, view.cards));
    const result = apply(prev, move);
    history = pushHistory(history, prev);
    state = result.state;
    message = '';
    marks = {};
    persist();
    if (!motion) {
      paint();
      if (result.completed.length) buzz('tick');
      if (isWon(state)) onWin();
      return;
    }
    const removal = result.completed.length ? removalDisplay(prev, move, result) : null;
    const display = removal ? removal.state : state;
    paint(display);
    let cards = elementsById(display.columns, view.cards);
    if (deal) {
      cards = new Map(dealOrder(prev, display).map((id) => [id, cards.get(id)]));
      cards.forEach((el) => el.classList.add('waiting')); // face down until it lands
    }
    busy = true;
    glide = new AbortController();
    const { signal } = glide;
    const mine = token;
    flip(before, cards, deal
      ? { duration: DEAL_MS, stagger: DEAL_STEP_MS, signal,
        onStart: (id, el) => el.classList.add('launched'),
        onEach: (id, el) => { el.classList.remove('waiting', 'launched'); buzz('tick'); } }
      : { duration: GLIDE_MS, signal }).then(() => {
      if (!alive || mine !== token) return;
      glide = null;
      if (removal) { animateRuns(removal); return; }
      busy = false;
      if (signal.aborted) paint();
      if (isWon(state)) onWin();
    });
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
    const move = plan.get(positionKey(state)) || hint(state, { seen: history.map(positionKey) });
    message = '';
    if (!move) {
      message = NO_HINT;
      marks = {};
    } else if (move.type === 'deal') marks = { deal: true };
    else marks = { source: [move.from, move.index], target: move.to };
    paint();
  }

  // ---- rescue: back to the latest position that can still be won ----

  const cancelRescue = () => { if (stopRescue) stopRescue(); stopRescue = null; };

  function onRescue() {
    if (busy || press || !state) return;
    busy = true;
    marks = {};
    const el = overlay(`
      <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
      <p role="status">Zoeken naar een weg naar winst… Dit kan even duren.</p>
      <div class="panel-actions"><button type="button" data-stop>Annuleren</button></div>`, true);
    const close = (text) => {
      cancelRescue();
      dismiss(el);
      busy = false;
      message = text;
      paint();
    };
    el.querySelector('[data-stop]').addEventListener('click', () => close(''));
    stopRescue = requestRescue([...history, state], (result) => {
      if (!result) { close(RESCUE_NONE); return; }
      const steps = history.length - result.index;
      if (!steps) {
        setRoute(state, result.path);
        persist();
        close(RESCUE_FINE);
        return;
      }
      close('');
      confirm(rescueQuestion(steps), () => {
        state = history[result.index];
        history = history.slice(0, result.index);
        setRoute(state, result.path);
        message = RESCUE_DONE;
        persist();
        paint();
      });
    }, () => close(RESCUE_ERROR));
  }

  // ---- pointer input: tap = best move, drag = move to the column under the finger ----

  function hitTest(e) {
    const box = els.tableau.getBoundingClientRect();
    const col = columnAt(e.clientX - box.left, size);
    if (col === null) return null;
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
    if (p.dead) return;
    const move = hintedMove(marks, state.columns, p.col, p.index) || bestMove(state, p.col, p.index);
    if (move) doMove(move);
    else if (p.index >= 0) flash(view.cards[p.col].slice(p.index), 'shake');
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
    if (levelNr) markSolved('spider', level, levelNr);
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

  // Removes a panel; for a moment it still catches taps, so the second tap of a double tap
  // does not land on the buttons that were under it.
  function dismiss(el) {
    el.className = 'tap-guard';
    el.innerHTML = '';
    later(() => el.remove(), 350);
  }

  function showFinish() {
    const el = overlay(`
      <h2>Gewonnen!</h2>
      <div class="panel-actions">
        <button class="primary" type="button" data-again>${levelNr ? 'Volgend level' : 'Nog een'}</button>
        <button type="button" data-home>Terug</button>
      </div>`, true);
    el.querySelector('[data-again]').addEventListener('click', () => (levelNr ? start(level, levelNr + 1) : showGrid(level)));
    el.querySelector('[data-home]').addEventListener('click', () => (levelNr ? showGrid(level) : goHome()));
  }

  // Nieuw spel keeps the save: stopping it is confirmed when another level is picked.
  function onNewGame() {
    if (busy || press) return;
    if (!history.length) remove(KEY);
    showPicker();
  }

  function confirm(question, onYes) {
    if (root.querySelector('.overlay')) return;
    const el = overlay(`
      <p>${question}</p>
      <div class="panel-actions">
        <button class="primary" type="button" data-yes>Ja</button>
        <button type="button" data-no>Nee</button>
      </div>`, false);
    el.querySelector('[data-yes]').addEventListener('click', () => { dismiss(el); onYes(); });
    el.querySelector('[data-no]').addEventListener('click', () => dismiss(el));
    el.addEventListener('click', (ev) => { if (ev.target === el && el.firstChild) dismiss(el); });
  }

  // Re-layout when the screen size changes (rotation, address bar).
  // A press or drag is cancelled (its geometry is stale: the grid re-centres at once).
  // During a run animation nothing is painted: its last step paints with a fresh measure.
  // Bursts of resize events are folded into one re-layout per frame.
  let resizeQueued = false;
  function relayout() {
    resizeQueued = false;
    if (!alive || !state || !els.tableau || !els.tableau.isConnected) return;
    if (press) {
      if (press.dragging) cancelDrag();
      else press = null;
    }
    if (glide) { stopGlide(); return; } // the animation's last step paints with a fresh measure
    if (!busy) paint();
  }
  const resizeListener = () => {
    if (resizeQueued) return;
    resizeQueued = true;
    const frame = globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
    frame(relayout);
  };
  globalThis.addEventListener('resize', resizeListener);

  // Resume a saved game; a save that cannot be restored or painted falls back to the picker.
  const saved = load(KEY, null);
  let resumed = false;
  try {
    const restored = restoreSaved(saved);
    if (restored) {
      level = restored.level;
      levelNr = restored.levelNr ?? null;
      play(restored.state, restored.history, restored.route);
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
      stopGlide();
      cancelRescue();
      globalThis.removeEventListener('resize', resizeListener);
    },
  };
}
