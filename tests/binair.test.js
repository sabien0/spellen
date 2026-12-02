import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engine, countSolutions } from '../js/games/binair.js';
import { mulberry32 } from '../js/core/rng.js';

const SIZE = [6, 8, 10];

// '0'/'1' = value, '.' = empty.
function parse(rows) {
  return rows.map((line) => [...line].map((ch) => (ch === '.' ? null : Number(ch))));
}

function puzzleFrom(rows, level = 1) {
  return { game: 'binair', level, rows: rows.length, cols: rows.length, givens: parse(rows), solution: null };
}

const clone = (b) => b.map((row) => row.slice());
const column = (b, c) => b.map((row) => row[c]);

function assertValidSolution(b) {
  const n = b.length;
  const lines = [...b, ...b[0].map((_, c) => column(b, c))];
  for (const line of lines) {
    assert.equal(line.length, n);
    assert.ok(line.every((v) => v === 0 || v === 1));
    assert.equal(line.filter((v) => v === 0).length, n / 2);
    for (let k = 0; k + 2 < n; k++) assert.ok(!(line[k] === line[k + 1] && line[k] === line[k + 2]), 'three in a row');
  }
  const rows = new Set(b.map((row) => row.join('')));
  const cols = new Set(b[0].map((_, c) => column(b, c).join('')));
  assert.equal(rows.size, n, 'duplicate rows');
  assert.equal(cols.size, n, 'duplicate columns');
}

for (const level of [1, 2, 3]) {
  for (let seed = 1; seed <= 5; seed++) {
    test(`generate level ${level} seed ${seed}: size, unique, solvable at its level, valid solution`, () => {
      const p = engine.generate(level, mulberry32(seed));
      const n = SIZE[level - 1];
      assert.equal(p.game, 'binair');
      assert.equal(p.level, level);
      assert.equal(p.rows, n);
      assert.equal(p.cols, n);
      assert.equal(countSolutions(p), 1);
      const res = engine.solveLogically(p, level);
      assert.equal(res.solved, true);
      if (level === 1) assert.ok(res.hardest <= 1);
      else assert.equal(res.hardest, level);
      assert.deepEqual(res.board, p.solution);
      assertValidSolution(p.solution);
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const g = p.givens[r][c];
          if (g !== null) assert.equal(g, p.solution[r][c]);
        }
      }
    });
  }
}

test('generate is deterministic for the same seed', () => {
  const a = engine.generate(3, mulberry32(7));
  const b = engine.generate(3, mulberry32(7));
  assert.deepEqual(a.givens, b.givens);
});

test('each generate call finishes well under 2 s', () => {
  for (const level of [1, 2, 3]) {
    const t0 = performance.now();
    engine.generate(level, mulberry32(11));
    assert.ok(performance.now() - t0 < 2000, `level ${level}`);
  }
});

test('countSolutions counts up to the limit and respects the uniqueness rule', () => {
  const empty = puzzleFrom(['......', '......', '......', '......', '......', '......']);
  assert.equal(countSolutions(empty), 2);
  assert.equal(countSolutions(empty, 5), 5);
  // Two equal full rows break the uniqueness rule.
  const dup = puzzleFrom(['001011', '001011', '......', '......', '......', '......']);
  assert.equal(countSolutions(dup), 0);
  const three = puzzleFrom(['000...', '......', '......', '......', '......', '......']);
  assert.equal(countSolutions(three), 0);
});

test('nextStep on [0,0,null,...] gives pair with value 1', () => {
  const p = puzzleFrom(['00....', '......', '......', '......', '......', '......']);
  const step = engine.nextStep(p, clone(p.givens));
  assert.deepEqual(step.cell, [0, 2]);
  assert.equal(step.value, 1);
  assert.equal(step.technique, 'pair');
  assert.equal(step.reason, 'Naast twee nullen moet een 1 staan.');
});

test('nextStep gap', () => {
  const p = puzzleFrom(['1.1...', '......', '......', '......', '......', '......']);
  const step = engine.nextStep(p, clone(p.givens));
  assert.deepEqual(step.cell, [0, 1]);
  assert.equal(step.value, 0);
  assert.equal(step.technique, 'gap');
  assert.equal(step.reason, 'Tussen twee enen moet een 0 staan.');
});

test('nextStep count', () => {
  const p = puzzleFrom(['010..0', '......', '......', '......', '......', '......']);
  const step = engine.nextStep(p, clone(p.givens));
  assert.deepEqual(step.cell, [0, 3]);
  assert.equal(step.value, 1);
  assert.equal(step.technique, 'count');
  assert.equal(step.reason, 'Deze rij heeft al genoeg nullen, dus hier komt een 1.');
});

test('nextStep count in a column says "deze kolom"', () => {
  const p = puzzleFrom(['1.....', '0.....', '1.....', '0.....', '1.....', '......']);
  const step = engine.nextStep(p, clone(p.givens));
  assert.deepEqual(step.cell, [5, 0]);
  assert.equal(step.value, 0);
  assert.equal(step.technique, 'count');
  assert.equal(step.reason, 'Deze kolom heeft al genoeg enen, dus hier komt een 0.');
});

test('nextStep count-advanced only from level 2', () => {
  const rows = ['0....0', '......', '......', '......', '......', '......'];
  assert.equal(engine.nextStep(puzzleFrom(rows, 1), parse(rows)), null);
  const step = engine.nextStep(puzzleFrom(rows, 2), parse(rows));
  assert.deepEqual(step.cell, [0, 1]);
  assert.equal(step.value, 1);
  assert.equal(step.technique, 'count-advanced');
  assert.equal(step.reason, 'Als hier een 0 komt, moeten de overige enen ergens drie op een rij komen. Dus hier komt een 1.');
});

test('nextStep unique-line only from level 3', () => {
  const rows = ['010011', '......', '......', '010..1', '......', '......'];
  assert.equal(engine.nextStep(puzzleFrom(rows, 2), parse(rows)), null);
  const step = engine.nextStep(puzzleFrom(rows, 3), parse(rows));
  assert.deepEqual(step.cell, [3, 3]);
  assert.equal(step.value, 1);
  assert.equal(step.technique, 'unique-line');
  assert.equal(step.reason, 'Hier komt een 1, anders wordt deze rij gelijk aan rij 1.');
});

test('nextStep returns null on a full board', () => {
  const p = engine.generate(1, mulberry32(3));
  assert.equal(engine.nextStep(p, clone(p.solution)), null);
});

test('following nextStep solves generated puzzles of every level with correct values', () => {
  const seen = new Set();
  for (const level of [1, 2, 3]) {
    for (let seed = 1; seed <= 3; seed++) {
      const p = engine.generate(level, mulberry32(seed));
      const board = clone(p.givens);
      let open = board.flat().filter((v) => v === null).length;
      while (open > 0) {
        const step = engine.nextStep(p, board);
        assert.ok(step, `level ${level} seed ${seed}: expected a step`);
        const [r, c] = step.cell;
        assert.equal(board[r][c], null);
        assert.equal(step.value, p.solution[r][c]);
        assert.equal(typeof step.reason, 'string');
        seen.add(step.technique);
        board[r][c] = step.value;
        open--;
      }
    }
  }
  for (const t of ['pair', 'gap', 'count', 'count-advanced', 'unique-line']) assert.ok(seen.has(t), t);
});

test('nextStep does not throw or loop on boards with wrong values', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const p = engine.generate(2, mulberry32(seed));
    const board = clone(p.givens);
    // Flip some givens to make the board wrong.
    let flips = 0;
    for (let r = 0; r < p.rows && flips < 3; r++) {
      for (let c = 0; c < p.cols && flips < 3; c++) {
        if (board[r][c] !== null && (r + c) % 3 === 0) { board[r][c] = 1 - board[r][c]; flips++; }
      }
    }
    for (let k = 0; k < p.rows * p.cols; k++) {
      const step = engine.nextStep(p, board);
      if (!step) break;
      assert.equal(typeof step.reason, 'string');
      assert.equal(board[step.cell[0]][step.cell[1]], null);
      board[step.cell[0]][step.cell[1]] = step.value;
    }
  }
});

test('groups and groupValid', () => {
  const p = puzzleFrom(['......', '......', '......', '......', '......', '......']);
  const gs = engine.groups(p);
  assert.equal(gs.length, 12);
  assert.equal(gs.filter((g) => g.kind === 'rij').length, 6);
  assert.equal(gs.filter((g) => g.kind === 'kolom').length, 6);
  assert.ok(gs.every((g) => g.cells.length === 6));
  const row0 = gs.find((g) => g.kind === 'rij' && g.cells.every(([r]) => r === 0));
  const row1 = gs.find((g) => g.kind === 'rij' && g.cells.every(([r]) => r === 1));

  const board = clone(p.givens);
  board[0] = [0, 0, 1, 1, 0, 1];
  assert.equal(engine.groupValid(p, board, row0), true);
  board[0] = [0, 0, 0, 1, 1, 1];
  assert.equal(engine.groupValid(p, board, row0), false);
  board[0] = [0, 1, 0, 1, 0, 0]; // unequal counts
  assert.equal(engine.groupValid(p, board, row0), false);
  board[0] = [0, 0, 1, 1, 0, null];
  assert.equal(engine.groupValid(p, board, row0), false);
  // Uniqueness between lines does not count for highlighting.
  board[0] = [0, 0, 1, 1, 0, 1];
  board[1] = [0, 0, 1, 1, 0, 1];
  assert.equal(engine.groupValid(p, board, row1), true);
});

test('engine metadata', () => {
  assert.equal(engine.id, 'binair');
  assert.equal(engine.name, 'Binaire puzzel');
  assert.deepEqual(engine.levels, ['Makkelijk', 'Gemiddeld', 'Moeilijk']);
  assert.deepEqual(engine.values({}), [0, 1]);
  assert.equal(engine.pencil, false);
});
