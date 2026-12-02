// Shared play screen for the puzzle games (Sudoku, binair, Suguru, Kakuro):
// header, board, message line, tool buttons, number bar; level picker and finish card.
import { PuzzleSession, requestPuzzle, FULL_BUT_WRONG } from '../core/session.js';
import { findGame } from '../games/registry.js';
import { buzz, flash } from '../core/feedback.js';
import { save, remove } from '../core/storage.js';
import { icon } from './icons.js';
import { goBack } from './nav.js';
import { levelNames, loadSaved } from './levels.js';
import { renderers, paintBoard } from './renderers.js';

export const CHECK_OK = 'Alles klopt tot nu toe.';
const CONFIRM_NEW = 'Dit spel stoppen en een nieuw spel beginnen?';
const GEN_ERROR = 'Er ging iets mis bij het maken van de puzzel.';
const LOADING = `
  <div class="loading" role="status">
    <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
    <p>Puzzel wordt gemaakt…</p>
  </div>`;

const GROUP_STEP_MS = 30; // lit group: per cell
const BOARD_STEP_MS = 40; // solved board: per diagonal
const LIT_MS = 700; // length of the cell-lit animation (css/app.css)

export function nextBinairValue(v) {
  if (v === null) return 0;
  return v === 0 ? 1 : null;
}

export function hasPlayerInput(session) {
  const { rows, cols } = session.puzzle;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!session.isEditable(r, c)) continue;
      if (session.board[r][c] !== null || session.pencil[r][c].size > 0) return true;
    }
  }
  return false;
}

// 'group': staggered per cell in group order; 'board': a diagonal wave from top-left.
export function waveDelays(cells, kind, reduced) {
  if (reduced) return cells.map(() => 0);
  if (kind === 'board') return cells.map(([r, c]) => (r + c) * BOARD_STEP_MS);
  return cells.map((_, i) => i * GROUP_STEP_MS);
}

const prefersReducedMotion = () => typeof globalThis.matchMedia === 'function'
  && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

const TOOLS = [
  ['undo', 'Ongedaan'],
  ['erase', 'Wissen'],
  ['pencil', 'Klad'],
  ['check', 'Controleer'],
  ['hint', 'Hint'],
];

export function mountPuzzleView(root, gameId) {
  const game = findGame(gameId);
  const { engine } = game;
  const key = `spel:${gameId}`;
  let alive = true;
  let token = 0; // bumps on every screen change; stale worker results are dropped
  const timers = new Set();
  let session = null;
  let cells = null;
  let message = '';
  let finished = false;
  let els = {};

  const later = (fn, ms) => {
    const t = setTimeout(() => { timers.delete(t); if (alive) fn(); }, ms);
    timers.add(t);
  };
  const clearTimers = () => { for (const t of timers) clearTimeout(t); timers.clear(); };
  const goHome = () => goBack();

  // Without a level name: picker/loading header (back + name only).
  function header(levelName) {
    const middle = levelName === undefined
      ? `<h1 class="small">${game.name}</h1>`
      : `<span class="title"><h1 class="small">${game.name}</h1><span class="level">${levelName}</span></span>
         <button class="text-btn" type="button" data-new>Nieuw spel</button>`;
    return `
      <header class="topbar">
        <button class="icon-btn" type="button" data-back aria-label="Terug">${icon('back')}</button>
        ${middle}
      </header>`;
  }

  function setScreen(html) {
    token++;
    clearTimers();
    finished = false;
    root.innerHTML = html;
    root.querySelector('[data-back]').addEventListener('click', goHome);
  }

  function showPicker() {
    session = null;
    setScreen(`
      ${header()}
      <p class="lead">Kies een niveau</p>
      <div class="level-list">
        ${levelNames(game).map((name, i) => `
          <button class="level-btn" type="button" data-level="${i + 1}">${name}</button>`).join('')}
      </div>`);
    root.querySelectorAll('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => start(Number(btn.dataset.level)));
    });
  }

  function start(level) {
    session = null;
    setScreen(`${header()}${LOADING}`);
    const mine = token;
    requestPuzzle(gameId, level).then((puzzle) => {
      if (!alive || mine !== token) return;
      const s = PuzzleSession.create(puzzle, engine);
      save(key, s.toJSON());
      play(s);
    }, () => {
      if (!alive || mine !== token) return;
      setScreen(`${header()}<p class="message error">${GEN_ERROR}</p>`);
    });
  }

  function play(s) {
    session = s;
    message = '';
    const { puzzle } = s;
    const tools = TOOLS.filter(([act]) => act !== 'pencil' || engine.pencil);
    setScreen(`
      <div class="puzzle">
        ${header(engine.levels[puzzle.level - 1] || '')}
        <div class="board-wrap"><div class="board board-${gameId}"></div></div>
        <p class="hint-line" aria-live="polite"></p>
        <div class="tools">
          ${tools.map(([act, label]) => `
            <button class="tool" type="button" data-act="${act}"${act === 'pencil' ? ' aria-pressed="false"' : ''}>${label}</button>`).join('')}
        </div>
        <div class="numbers">
          ${engine.values(puzzle).map((v) => `
            <button class="num" type="button" data-value="${v}">${v}</button>`).join('')}
        </div>
      </div>`);
    els = {
      board: root.querySelector('.board'),
      line: root.querySelector('.hint-line'),
      pencil: root.querySelector('[data-act="pencil"]'),
      numbers: root.querySelector('.numbers'),
    };
    cells = renderers[gameId]({ el: els.board, puzzle });
    root.querySelector('[data-new]').addEventListener('click', onNewGame);
    els.board.addEventListener('click', onBoardTap);
    root.querySelector('.tools').addEventListener('click', onTool);
    els.numbers.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-value]');
      if (!btn || finished) return;
      message = '';
      afterAction(session.input(Number(btn.dataset.value)));
    });
    paint();
  }

  function paint() {
    paintBoard(cells, session);
    els.line.textContent = message || session.hint.message || '';
    if (els.pencil) els.pencil.setAttribute('aria-pressed', String(session.pencilMode));
    els.numbers.classList.toggle('pencil', session.pencilMode);
  }

  function onBoardTap(e) {
    const cell = e.target.closest('.cell');
    if (!cell || finished) return;
    const r = Number(cell.dataset.r);
    const c = Number(cell.dataset.c);
    session.select(r, c);
    if (gameId === 'binair' && session.isEditable(r, c)) {
      message = '';
      const next = nextBinairValue(session.board[r][c]);
      afterAction(next === null ? session.erase() : session.input(next));
      return;
    }
    paint();
  }

  function onTool(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn || finished) return;
    const act = btn.dataset.act;
    if (act === 'pencil') {
      session.togglePencil();
      paint();
      return;
    }
    message = '';
    if (act === 'undo') afterAction(session.undo());
    else if (act === 'erase') afterAction(session.erase());
    else if (act === 'hint') afterAction(session.pressHint());
    else if (act === 'check') {
      if (session.check().wrong.length === 0) message = CHECK_OK;
      paint();
    }
  }

  function afterAction(events) {
    if (events.solved) { onSolved(); return; }
    save(key, session.toJSON());
    if (events.fullButWrong) message = FULL_BUT_WRONG;
    paint();
    if (events.lit.length) {
      const seen = new Set();
      const list = [];
      for (const g of events.lit) {
        for (const [r, c] of g.cells) {
          if (!seen.has(`${r},${c}`)) { seen.add(`${r},${c}`); list.push([r, c]); }
        }
      }
      wave(list, 'group');
      buzz('lit');
    }
  }

  // Returns the time until the last cell has finished lighting up.
  function wave(list, kind) {
    const delays = waveDelays(list, kind, prefersReducedMotion());
    list.forEach(([r, c], i) => {
      const el = cells[r][c];
      if (delays[i] === 0) flash([el]);
      else later(() => flash([el]), delays[i]);
    });
    return Math.max(0, ...delays) + LIT_MS;
  }

  function onSolved() {
    finished = true;
    remove(key);
    session.selected = null;
    message = '';
    paint();
    buzz('win');
    if (prefersReducedMotion()) { showFinish(); return; }
    const { rows, cols, blocked } = session.puzzle;
    const all = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) if (!(blocked && blocked[r][c])) all.push([r, c]);
    }
    later(showFinish, wave(all, 'board'));
  }

  function overlay(html, center) {
    const el = document.createElement('div');
    el.className = `overlay${center ? ' center' : ''}`;
    el.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${html}</div>`;
    root.append(el);
    return el;
  }

  function showFinish() {
    const level = session.puzzle.level;
    const el = overlay(`
      <h2>Opgelost!</h2>
      <div class="panel-actions">
        <button class="primary" type="button" data-again>Nog een</button>
        <button type="button" data-home>Terug</button>
      </div>`, true);
    el.querySelector('[data-again]').addEventListener('click', () => start(level));
    el.querySelector('[data-home]').addEventListener('click', goHome);
  }

  function onNewGame() {
    if (finished) return;
    const stop = () => { remove(key); showPicker(); };
    if (!hasPlayerInput(session)) { stop(); return; }
    if (root.querySelector('.overlay')) return;
    const el = overlay(`
      <p>${CONFIRM_NEW}</p>
      <div class="panel-actions">
        <button class="primary" type="button" data-yes>Ja</button>
        <button type="button" data-no>Nee</button>
      </div>`, false);
    el.querySelector('[data-yes]').addEventListener('click', stop);
    el.querySelector('[data-no]').addEventListener('click', () => el.remove());
    el.addEventListener('click', (e) => { if (e.target === el) el.remove(); });
  }

  // Resume a saved game; a save that cannot be restored or painted falls back to the picker.
  const restored = loadSaved(gameId);
  let resumed = false;
  if (restored) {
    try {
      const s = PuzzleSession.fromJSON(restored, engine);
      if (s) { play(s); resumed = true; }
    } catch { /* corrupt save */ }
  }
  if (!resumed) {
    if (restored) remove(key);
    showPicker();
  }

  return {
    destroy() {
      alive = false;
      token++;
      clearTimers();
    },
  };
}
