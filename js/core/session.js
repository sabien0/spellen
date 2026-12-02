// Puzzle session: input, pencil marks, check, hint flow, lighting groups, saving.
import { History } from './history.js';
import { cloneGrid, neighbors8 } from './grid.js';
import { newSeed } from './rng.js';
import { findGame } from '../games/registry.js';

export const ERROR_HINT = 'Er staat ergens een fout. Druk op Controleer om te zien waar.';
export const NO_HINT = 'Geen hint gevonden.';
export const FULL_BUT_WRONG = 'Alles is ingevuld, maar nog niet helemaal goed.';

const noEvents = () => ({ lit: [], solved: false, fullButWrong: false });
const isGrid = (g, rows, cols) => Array.isArray(g) && g.length === rows
  && g.every((row) => Array.isArray(row) && row.length === cols);
const isCellValue = (v) => v === null || Number.isInteger(v);
const inRange = (r, c, rows, cols) => Number.isInteger(r) && Number.isInteger(c)
  && r >= 0 && r < rows && c >= 0 && c < cols;

export class PuzzleSession {
  #history = new History();
  #peers; // index -> Array<[r,c]> cells whose pencil marks lose a placed digit
  #groupsOf; // index -> Group[] containing that cell

  constructor(puzzle, engine) {
    this.puzzle = puzzle;
    this.engine = engine;
    this.board = cloneGrid(puzzle.givens);
    this.pencil = puzzle.givens.map((row) => row.map(() => new Set()));
    this.selected = null;
    this.pencilMode = false;
    this.checkMarks = new Set();
    this.hint = { stage: 0 };
    this.#indexGroups();
  }

  static create(puzzle, engine = findGame(puzzle.game)?.engine) {
    return new PuzzleSession(puzzle, engine);
  }

  static fromJSON(obj, engine) {
    try {
      if (!obj || typeof obj !== 'object' || !engine) return null;
      const { puzzle, board, pencil, history } = obj;
      if (!puzzle || typeof puzzle !== 'object' || puzzle.game !== engine.id) return null;
      const { rows, cols } = puzzle;
      if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1) return null;
      if (!isGrid(puzzle.givens, rows, cols) || !isGrid(puzzle.solution, rows, cols)) return null;
      if (!isGrid(board, rows, cols) || !board.every((row) => row.every(isCellValue))) return null;
      if (!isGrid(pencil, rows, cols)
        || !pencil.every((row) => row.every((m) => Array.isArray(m) && m.every(Number.isInteger)))) return null;
      if (!Array.isArray(history) || !history.every((e) => e && Array.isArray(e.changes)
        && e.changes.every((ch) => ch && inRange(ch.r, ch.c, rows, cols) && isCellValue(ch.value)
          && Array.isArray(ch.pencil) && ch.pencil.every(Number.isInteger)))) return null;
      const s = new PuzzleSession(puzzle, engine);
      s.board = cloneGrid(board);
      s.pencil = pencil.map((row) => row.map((m) => new Set(m)));
      s.#history = History.fromJSON(history);
      return s;
    } catch {
      return null;
    }
  }

  toJSON() {
    return {
      puzzle: this.puzzle,
      board: cloneGrid(this.board),
      pencil: this.pencil.map((row) => row.map((m) => [...m])),
      history: this.#history.toJSON(),
    };
  }

  isEditable(r, c) {
    const { rows, cols, givens, blocked } = this.puzzle;
    if (!inRange(r, c, rows, cols)) return false;
    if (blocked && blocked[r][c]) return false;
    return givens[r][c] === null || givens[r][c] === undefined;
  }

  select(r, c) {
    const { rows, cols, blocked } = this.puzzle;
    if (!inRange(r, c, rows, cols) || (blocked && blocked[r][c])) return;
    const same = this.selected && this.selected[0] === r && this.selected[1] === c;
    this.selected = [r, c];
    if (!same) this.#resetHint();
  }

  togglePencil() {
    if (this.engine.pencil) this.pencilMode = !this.pencilMode;
  }

  input(value) {
    this.#clearTransient();
    if (!this.selected || !this.engine.values(this.puzzle).includes(value)) return noEvents();
    const [r, c] = this.selected;
    if (!this.isEditable(r, c)) return noEvents();
    if (this.pencilMode && this.engine.pencil) {
      if (this.board[r][c] !== null) return noEvents();
      this.#history.push({ changes: [this.#snapshot(r, c)] });
      const marks = this.pencil[r][c];
      if (marks.has(value)) marks.delete(value); else marks.add(value);
      return noEvents();
    }
    return this.#place(r, c, value);
  }

  erase() {
    this.#clearTransient();
    if (!this.selected) return noEvents();
    const [r, c] = this.selected;
    if (!this.isEditable(r, c)) return noEvents();
    if (this.board[r][c] === null && this.pencil[r][c].size === 0) return noEvents();
    this.#history.push({ changes: [this.#snapshot(r, c)] });
    this.board[r][c] = null;
    this.pencil[r][c] = new Set();
    return noEvents();
  }

  undo() {
    this.#clearTransient();
    const entry = this.#history.undo();
    if (!entry) return noEvents();
    let valueChanged = false;
    for (let i = entry.changes.length - 1; i >= 0; i--) {
      const { r, c, value, pencil } = entry.changes[i];
      if (this.board[r][c] !== value) valueChanged = true;
      this.board[r][c] = value;
      this.pencil[r][c] = new Set(pencil);
    }
    return valueChanged ? { lit: [], ...this.#status() } : noEvents();
  }

  check() {
    this.#resetHint();
    const wrong = this.#wrongCells();
    this.checkMarks = new Set(wrong.map(([r, c]) => `${r},${c}`));
    return { wrong };
  }

  pressHint() {
    if (this.#wrongCells().length) {
      this.hint = { stage: 0, message: ERROR_HINT };
      return noEvents();
    }
    const { stage, step } = this.hint;
    if (stage === 1) {
      this.hint = { stage: 2, step, message: step.reason };
      return noEvents();
    }
    if (stage === 2) {
      const [r, c] = step.cell;
      const events = this.#place(r, c, step.value);
      this.hint = { stage: 0 };
      return events;
    }
    const next = this.engine.nextStep(this.puzzle, this.board);
    if (!next) {
      this.hint = { stage: 0, message: NO_HINT };
      return noEvents();
    }
    this.hint = { stage: 1, step: next };
    this.selected = [next.cell[0], next.cell[1]];
    return noEvents();
  }

  // ---- internals ----

  #indexGroups() {
    const { rows, cols } = this.puzzle;
    this.#groupsOf = Array.from({ length: rows * cols }, () => []);
    const peerKeys = Array.from({ length: rows * cols }, () => new Set());
    for (const group of this.engine.groups(this.puzzle)) {
      for (const [r, c] of group.cells) {
        this.#groupsOf[r * cols + c].push(group);
        for (const [pr, pc] of group.cells) peerKeys[r * cols + c].add(pr * cols + pc);
      }
    }
    if (this.puzzle.game === 'suguru') {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        for (const [nr, nc] of neighbors8(r, c, rows, cols)) peerKeys[r * cols + c].add(nr * cols + nc);
      }
    }
    this.#peers = peerKeys.map((set, i) => [...set].filter((k) => k !== i)
      .map((k) => [Math.floor(k / cols), k % cols]));
  }

  #snapshot(r, c) {
    return { r, c, value: this.board[r][c], pencil: [...this.pencil[r][c]] };
  }

  #place(r, c, value) {
    this.#clearTransient();
    if (this.board[r][c] === value) return noEvents();
    const { cols } = this.puzzle;
    const groups = this.#groupsOf[r * cols + c];
    const wasValid = groups.map((g) => this.engine.groupValid(this.puzzle, this.board, g));
    const changes = [this.#snapshot(r, c)];
    for (const [pr, pc] of this.#peers[r * cols + c]) {
      if (this.pencil[pr][pc].has(value)) {
        changes.push(this.#snapshot(pr, pc));
        this.pencil[pr][pc].delete(value);
      }
    }
    this.board[r][c] = value;
    this.pencil[r][c] = new Set();
    this.#history.push({ changes });
    const lit = groups.filter((g, i) => !wasValid[i] && this.engine.groupValid(this.puzzle, this.board, g));
    return { lit, ...this.#status() };
  }

  #status() {
    const { rows, cols, solution } = this.puzzle;
    let full = true;
    let right = true;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!this.isEditable(r, c)) continue;
      if (this.board[r][c] === null) full = false;
      else if (this.board[r][c] !== solution[r][c]) right = false;
    }
    return { solved: full && right, fullButWrong: full && !right };
  }

  #wrongCells() {
    const { rows, cols, solution } = this.puzzle;
    const wrong = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (this.isEditable(r, c) && this.board[r][c] !== null && this.board[r][c] !== solution[r][c]) {
        wrong.push([r, c]);
      }
    }
    return wrong;
  }

  #resetHint() {
    this.hint = { stage: 0 };
  }

  #clearTransient() {
    this.checkMarks = new Set();
    this.#resetHint();
  }
}

// ---- generation worker (started lazily; never touched on import) ----

let worker = null;
let nextId = 1;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./generate-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const { id, puzzle, spiderState, error } = e.data || {};
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.reject(new Error(error));
    else p.resolve(puzzle || spiderState);
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || 'Fout in de puzzelmaker.'));
    pending.clear();
    worker.terminate();
    worker = null;
  };
  return worker;
}

export function requestPuzzle(game, level, seed = newSeed()) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, game, level, seed });
  });
}
