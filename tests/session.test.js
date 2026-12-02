import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PuzzleSession } from '../js/core/session.js';
import { registry } from '../js/games/registry.js';
import { handleMessage } from '../js/core/generate-worker.js';
import { engine as sudoku } from '../js/games/sudoku.js';
import { engine as binair } from '../js/games/binair.js';
import { engine as suguru } from '../js/games/suguru.js';
import { engine as kakuro } from '../js/games/kakuro.js';
import { mulberry32 } from '../js/core/rng.js';

// Classic easy sudoku (Wikipedia); solution row 0 = 534678912.
const EASY = [
  '53..7....',
  '6..195...',
  '.98....6.',
  '8...6...3',
  '4..8.3..1',
  '7...2...6',
  '.6....28.',
  '...419..5',
  '....8..79',
];

function easyPuzzle() {
  const givens = EASY.map((line) => [...line].map((ch) => (ch === '.' ? null : Number(ch))));
  const p = { game: 'sudoku', level: 1, rows: 9, cols: 9, givens, solution: null };
  p.solution = sudoku.solveLogically(p, 1).board;
  return p;
}

function put(s, r, c, v) {
  s.select(r, c);
  return s.input(v);
}

function emptyCells(p) {
  const out = [];
  for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) {
    if (p.givens[r][c] === null && !(p.blocked && p.blocked[r][c])) out.push([r, c]);
  }
  return out;
}

const isRow0 = (g) => g.kind === 'rij' && g.cells.every(([r]) => r === 0);

test('input that completes a row lights that row once', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  const row0 = emptyCells(p).filter(([r]) => r === 0);
  let ev;
  for (const [r, c] of row0) {
    assert.equal(ev?.lit.some(isRow0) ?? false, false);
    ev = put(s, r, c, p.solution[r][c]);
  }
  assert.ok(ev.lit.some(isRow0));
  const ev2 = put(s, 1, 1, p.solution[1][1]);
  assert.equal(ev2.lit.some(isRow0), false);
});

test('row full without duplicates but different from solution still lights', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  const row0 = emptyCells(p).filter(([r]) => r === 0);
  const vals = row0.map(([r, c]) => p.solution[r][c]);
  const rotated = [...vals.slice(1), vals[0]];
  let ev;
  row0.forEach(([r, c], i) => { ev = put(s, r, c, rotated[i]); });
  assert.notDeepEqual(s.board[0], p.solution[0]);
  assert.ok(ev.lit.some(isRow0));
});

test('all correct gives solved; all full with one fault gives fullButWrong', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  const cells = emptyCells(p);
  let ev;
  for (const [r, c] of cells) ev = put(s, r, c, p.solution[r][c]);
  assert.equal(ev.solved, true);
  assert.equal(ev.fullButWrong, false);

  const t = PuzzleSession.create(p);
  const [wr, wc] = cells[0];
  for (const [r, c] of cells.slice(1)) ev = put(t, r, c, p.solution[r][c]);
  assert.equal(ev.fullButWrong, false);
  ev = put(t, wr, wc, (p.solution[wr][wc] % 9) + 1);
  assert.equal(ev.solved, false);
  assert.equal(ev.fullButWrong, true);
});

test('check returns exactly the wrong cells and next input clears the marks', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  put(s, 0, 2, 4); // correct
  put(s, 0, 3, 7); // wrong (6)
  put(s, 8, 0, 1); // wrong (3)
  const { wrong } = s.check();
  const key = (a) => a.map(([r, c]) => `${r},${c}`).sort();
  assert.deepEqual(key(wrong), ['0,3', '8,0']);
  assert.deepEqual([...s.checkMarks].sort(), ['0,3', '8,0']);
  put(s, 1, 1, 7);
  assert.equal(s.checkMarks.size, 0);
});

test('pressHint with a fault on the board shows the error sentence', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  put(s, 0, 3, 7); // wrong
  s.select(0, 3);
  s.selected = null;
  s.pressHint();
  assert.equal(s.hint.message, 'Er staat ergens een fout. Druk op Controleer om te zien waar.');
  assert.equal(s.hint.stage, 0);
  assert.equal(s.hint.step, undefined);
  assert.equal(s.selected, null);
});

test('pressHint three times selects, explains, fills; undo removes it', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  const before = JSON.stringify(s.board);
  s.pressHint();
  assert.equal(s.hint.stage, 1);
  const step = s.hint.step;
  assert.deepEqual(s.selected, step.cell);
  assert.equal(JSON.stringify(s.board), before);
  s.pressHint();
  assert.equal(s.hint.stage, 2);
  assert.equal(s.hint.message, step.reason);
  s.pressHint();
  const [r, c] = step.cell;
  assert.equal(s.board[r][c], step.value);
  assert.equal(s.hint.stage, 0);
  s.undo();
  assert.equal(s.board[r][c], null);
  assert.equal(JSON.stringify(s.board), before);
});

test('any other input resets the hint', () => {
  const s = PuzzleSession.create(easyPuzzle());
  s.pressHint();
  s.pressHint();
  put(s, 8, 8, 9);
  assert.equal(s.hint.stage, 0);
  assert.equal(s.hint.message, undefined);
});

test('pencil mode toggles marks; final digit clears it from peers; undo restores', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  s.togglePencil();
  assert.equal(s.pencilMode, true);
  put(s, 0, 2, 3);
  assert.ok(s.pencil[0][2].has(3));
  assert.equal(s.board[0][2], null);
  put(s, 0, 2, 3);
  assert.equal(s.pencil[0][2].has(3), false);

  put(s, 0, 3, 4); // same row
  put(s, 1, 2, 4); // same column and block
  put(s, 8, 6, 4); // unrelated
  s.togglePencil();
  put(s, 0, 2, 4);
  assert.equal(s.board[0][2], 4);
  assert.equal(s.pencil[0][3].has(4), false);
  assert.equal(s.pencil[1][2].has(4), false);
  assert.ok(s.pencil[8][6].has(4));
  s.undo();
  assert.equal(s.board[0][2], null);
  assert.ok(s.pencil[0][3].has(4));
  assert.ok(s.pencil[1][2].has(4));
});

test('givens cannot be overwritten or erased', () => {
  const s = PuzzleSession.create(easyPuzzle());
  put(s, 0, 0, 1);
  assert.equal(s.board[0][0], 5);
  s.select(0, 0);
  s.erase();
  assert.equal(s.board[0][0], 5);
});

test('erase clears value and pencil and is undoable', () => {
  const s = PuzzleSession.create(easyPuzzle());
  put(s, 0, 2, 4);
  s.erase();
  assert.equal(s.board[0][2], null);
  s.undo();
  assert.equal(s.board[0][2], 4);
});

test('fromJSON round-trips board, pencil and undo history; rejects garbage', () => {
  const p = easyPuzzle();
  const s = PuzzleSession.create(p);
  put(s, 0, 2, 4);
  s.togglePencil();
  put(s, 0, 3, 6);
  put(s, 0, 3, 7);
  s.togglePencil();
  put(s, 1, 1, 7);
  const json = JSON.parse(JSON.stringify(s.toJSON()));
  assert.equal('hint' in json, false);
  const t = PuzzleSession.fromJSON(json, sudoku);
  assert.ok(t);
  assert.deepEqual(t.board, s.board);
  assert.ok(t.pencil[0][3].has(6) && t.pencil[0][3].has(7));
  const marks = (x) => x.pencil.map((row) => row.map((set) => [...set].sort()));
  for (let i = 0; i < 4; i++) {
    s.undo();
    t.undo();
    assert.deepEqual(t.board, s.board);
    assert.deepEqual(marks(t), marks(s));
  }
  assert.equal(t.board[0][2], null);
  assert.equal(t.pencil[0][3].size, 0);
  assert.equal(PuzzleSession.fromJSON({ rommel: 1 }, sudoku), null);
  assert.equal(PuzzleSession.fromJSON(null, sudoku), null);
  assert.equal(PuzzleSession.fromJSON({ ...json, board: [[1]] }, sudoku), null);
});

test('binair: values 0/1 are set directly and pencil mode is a no-op', () => {
  const p = binair.generate(1, mulberry32(1));
  const s = PuzzleSession.create(p);
  const [r, c] = emptyCells(p)[0];
  s.togglePencil();
  assert.equal(s.pencilMode, false);
  put(s, r, c, 0);
  assert.equal(s.board[r][c], 0);
  put(s, r, c, 1);
  assert.equal(s.board[r][c], 1);
});

test('suguru: final digit also clears pencil marks of the 8 neighbours', () => {
  const p = suguru.generate(1, mulberry32(1));
  const s = PuzzleSession.create(p);
  const cells = emptyCells(p);
  const regionOf = (r, c) => p.regions[r][c];
  // find an empty cell with an empty diagonal neighbour in another region
  let pair = null;
  for (const [r, c] of cells) {
    for (const [nr, nc] of cells) {
      if (Math.abs(nr - r) === 1 && Math.abs(nc - c) <= 1 && regionOf(nr, nc) !== regionOf(r, c)) { pair = [[r, c], [nr, nc]]; break; }
    }
    if (pair) break;
  }
  assert.ok(pair);
  const [[r, c], [nr, nc]] = pair;
  const v = p.solution[r][c];
  s.togglePencil();
  put(s, nr, nc, v);
  s.togglePencil();
  put(s, r, c, v);
  assert.equal(s.pencil[nr][nc].has(v), false);
  s.undo();
  assert.ok(s.pencil[nr][nc].has(v));
});

test('kakuro: blocked cells cannot be selected; givens are protected', () => {
  const p = kakuro.generate(1, mulberry32(1));
  const s = PuzzleSession.create(p);
  s.select(0, 0);
  assert.equal(s.selected, null);
  s.input(5);
  assert.equal(s.board[0][0], null);
  let given = null;
  for (let r = 0; r < p.rows && !given; r++) for (let c = 0; c < p.cols; c++) if (p.givens[r][c] !== null) { given = [r, c]; break; }
  assert.ok(given);
  const [gr, gc] = given;
  const old = s.board[gr][gc];
  put(s, gr, gc, old === 9 ? 8 : old + 1);
  assert.equal(s.board[gr][gc], old);
  s.erase();
  assert.equal(s.board[gr][gc], old);
});

test('registry lists the games in order with icons', () => {
  assert.deepEqual(registry.map((g) => g.id), ['spider', 'sudoku', 'binair', 'suguru', 'kakuro']);
  assert.deepEqual(registry.map((g) => g.icon), ['cards', 'grid-3x3', 'binary', 'layout-grid', 'plus']);
  assert.deepEqual(registry.map((g) => g.kind), ['spider', 'puzzle', 'puzzle', 'puzzle', 'puzzle']);
  assert.equal('engine' in registry[0], false);
  assert.equal(registry[1].engine, sudoku);
  assert.equal(registry[1].name, 'Sudoku');
});

test('worker handler generates puzzles and spider deals deterministically', () => {
  const a = handleMessage({ id: 7, game: 'sudoku', level: 1, seed: 42 });
  assert.equal(a.id, 7);
  assert.equal(a.puzzle.game, 'sudoku');
  assert.deepEqual(handleMessage({ id: 8, game: 'sudoku', level: 1, seed: 42 }).puzzle, a.puzzle);
  const sp = handleMessage({ id: 9, game: 'spider', level: 2, seed: 3 });
  assert.equal(sp.id, 9);
  assert.equal(sp.spiderState.suits, 2);
  assert.equal(sp.spiderState.columns.length, 10);
  const bad = handleMessage({ id: 10, game: 'schaak', level: 1, seed: 1 });
  assert.equal(bad.id, 10);
  assert.equal(typeof bad.error, 'string');
});
