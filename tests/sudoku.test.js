import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engine, countSolutions } from '../js/games/sudoku.js';
import { mulberry32 } from '../js/core/rng.js';

function parse(rows) {
  return rows.map((line) => [...line].map((ch) => (ch === '.' || ch === '0' ? null : Number(ch))));
}

function puzzleFrom(rows, level = 1) {
  return { game: 'sudoku', level, rows: 9, cols: 9, givens: parse(rows), solution: null };
}

// Classic easy sudoku (Wikipedia), unique solution, solvable with singles only.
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

// Verified with this solver: stuck at level 1, solved at level 2, and NOT
// solvable at level 2 with naked pairs disabled (pointing/claiming alone).
const NAKED_PAIR = [
  '..7...4..',
  '19.2.....',
  '4....51.6',
  '...89....',
  '7.......2',
  '....56...',
  '8.61....7',
  '.....9.15',
  '..3...6..',
];

test('easy sudoku is solved with level-1 techniques only', () => {
  const p = puzzleFrom(EASY);
  assert.equal(countSolutions(p), 1);
  const res = engine.solveLogically(p, 1);
  assert.equal(res.solved, true);
  assert.equal(res.hardest, 1);
  assert.ok(res.board.every((row) => row.every((v) => v >= 1 && v <= 9)));
});

test('naked-pair sudoku fails at level 1 and is solved at level 2', () => {
  const p = puzzleFrom(NAKED_PAIR, 2);
  assert.equal(countSolutions(p), 1);
  assert.equal(engine.solveLogically(p, 1).solved, false);
  const res = engine.solveLogically(p, 2);
  assert.equal(res.solved, true);
  assert.equal(res.hardest, 2);
  assert.ok(res.techniques.includes('naked-pair'));
});

for (const level of [1, 2, 3]) {
  for (let seed = 1; seed <= 5; seed++) {
    test(`generate level ${level} seed ${seed}: unique, solvable at its level, givens fit solution`, () => {
      const p = engine.generate(level, mulberry32(seed));
      assert.equal(p.game, 'sudoku');
      assert.equal(p.level, level);
      assert.equal(p.rows, 9);
      assert.equal(p.cols, 9);
      assert.equal(countSolutions(p), 1);
      const res = engine.solveLogically(p, level);
      assert.equal(res.solved, true);
      assert.ok(res.hardest <= level);
      assert.deepEqual(res.board, p.solution);
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          const g = p.givens[r][c];
          if (g !== null) assert.equal(g, p.solution[r][c]);
        }
      }
    });
  }
}

test('generate is deterministic for the same seed', () => {
  const a = engine.generate(2, mulberry32(7));
  const b = engine.generate(2, mulberry32(7));
  assert.deepEqual(a.givens, b.givens);
});

test('generate level 3 seed 1 finishes in under 5 s', () => {
  const t0 = performance.now();
  engine.generate(3, mulberry32(1));
  assert.ok(performance.now() - t0 < 5000);
});

test('nextStep on a board with one open cell gives that cell and value', () => {
  const p = engine.generate(1, mulberry32(3));
  const board = p.solution.map((row) => row.slice());
  board[4][6] = null;
  const step = engine.nextStep(p, board);
  assert.deepEqual(step.cell, [4, 6]);
  assert.equal(step.value, p.solution[4][6]);
  assert.ok(['naked-single', 'hidden-single'].includes(step.technique));
  assert.ok(step.reason.includes(String(p.solution[4][6])));
});

test('nextStep returns null on a full board', () => {
  const p = engine.generate(1, mulberry32(3));
  assert.equal(engine.nextStep(p, p.solution.map((row) => row.slice())), null);
});

test('nextStep on the easy puzzle gives a correct single with a Dutch reason', () => {
  const p = puzzleFrom(EASY);
  const solved = engine.solveLogically(p, 1).board;
  const step = engine.nextStep(p, p.givens.map((row) => row.slice()));
  const [r, c] = step.cell;
  assert.equal(p.givens[r][c], null);
  assert.equal(step.value, solved[r][c]);
  const v = step.value;
  if (step.technique === 'naked-single') {
    assert.equal(step.reason, `Dit vakje kan alleen nog een ${v} zijn.`);
  } else {
    assert.equal(step.technique, 'hidden-single');
    assert.match(step.reason, new RegExp(`^In (deze rij|deze kolom|dit blok) kan de ${v} alleen nog hier\\.$`));
  }
});

test('nextStep on the naked-pair puzzle needs a level-2 technique and explains it', () => {
  const p = puzzleFrom(NAKED_PAIR, 2);
  const solved = engine.solveLogically(p, 2).board;
  const board = p.givens.map((row) => row.slice());
  // Follow hints until a level-2 technique is required.
  let step;
  for (let i = 0; i < 81; i++) {
    step = engine.nextStep(p, board);
    assert.ok(step, 'expected a step');
    const [r, c] = step.cell;
    assert.equal(step.value, solved[r][c]);
    if (!['naked-single', 'hidden-single'].includes(step.technique)) break;
    board[r][c] = step.value;
  }
  assert.ok(['pointing', 'claiming', 'naked-pair'].includes(step.technique));
  assert.match(step.reason, /^(In blok \d moet de \d in (rij|kolom) \d staan, dus (valt de \d hier af|kan de \d elders in (rij|kolom|blok) \d niet meer)\.|Twee vakjes in (deze rij|deze kolom|dit blok) delen \d en \d, dus vallen die hier af\.|Twee vakjes in (rij|kolom|blok) \d delen \d en \d, dus kunnen de \d en \d nergens anders in (rij|kolom|blok) \d\.) (Dit vakje kan alleen nog een \d zijn\.|In (deze rij|deze kolom|dit blok) kan de \d alleen nog hier\.)$/);
  // At level 1 the same board yields no step.
  assert.equal(engine.nextStep({ ...p, level: 1 }, board), null);
});

test('following nextStep solves generated puzzles of every level with correct values', () => {
  for (const level of [1, 2, 3]) {
    for (let seed = 1; seed <= 3; seed++) {
      const p = engine.generate(level, mulberry32(seed));
      const board = p.givens.map((row) => row.slice());
      let open = board.flat().filter((v) => v === null).length;
      while (open > 0) {
        const step = engine.nextStep(p, board);
        assert.ok(step, `level ${level} seed ${seed}: expected a step`);
        const [r, c] = step.cell;
        assert.equal(board[r][c], null);
        assert.equal(step.value, p.solution[r][c]);
        assert.ok(step.reason.includes(String(step.value)));
        board[r][c] = step.value;
        open--;
      }
    }
  }
});

test('Dutch grammar: "dit blok" for blocks, "deze rij/kolom" for rows and columns', () => {
  let blockReason = null;
  const reasons = [];
  for (let seed = 1; seed <= 3; seed++) {
    const p = engine.generate(3, mulberry32(seed));
    const board = p.givens.map((row) => row.slice());
    for (let step = engine.nextStep(p, board); step; step = engine.nextStep(p, board)) {
      reasons.push(step.reason);
      if (!blockReason && step.technique === 'hidden-single' && step.reason.includes('blok')) blockReason = step.reason;
      board[step.cell[0]][step.cell[1]] = step.value;
    }
  }
  assert.ok(blockReason, 'expected a hidden single in a block');
  assert.ok(blockReason.startsWith('In dit blok kan de '), blockReason);
  for (const reason of reasons) {
    assert.ok(!reason.includes('deze blok'), reason);
    assert.ok(!/dit (rij|kolom)/.test(reason), reason);
  }
});

test('elimination hints only say "hier" when the eliminated cell is the hint cell', () => {
  let elsewhere = 0, here = 0;
  for (const level of [2, 3]) {
    for (let seed = 1; seed <= 10; seed++) {
      const p = engine.generate(level, mulberry32(seed));
      const board = p.givens.map((row) => row.slice());
      for (let step = engine.nextStep(p, board); step; step = engine.nextStep(p, board)) {
        board[step.cell[0]][step.cell[1]] = step.value;
        const [elim, single] = step.reason.split(/(?<=\.) /);
        if (!single) continue; // a plain single, no elimination
        if (single.startsWith('In ')) {
          // Hidden single: the eliminations happened in other cells.
          elsewhere++;
          assert.ok(!/\bhier\b/.test(elim), step.reason);
          assert.ok(!/\b(deze|dit)\b/.test(elim), step.reason);
        } else {
          here++;
        }
      }
    }
  }
  assert.ok(elsewhere > 0 && here > 0, `elsewhere ${elsewhere}, here ${here}`);
});

test('nextStep does not throw on a board with a wrong value', () => {
  const p = puzzleFrom(EASY);
  const board = p.givens.map((row) => row.slice());
  board[0][2] = 5; // duplicate 5 in row 1
  const step = engine.nextStep(p, board);
  assert.ok(step === null || typeof step.reason === 'string');
});

test('groups and groupValid', () => {
  const p = engine.generate(1, mulberry32(2));
  const gs = engine.groups(p);
  assert.equal(gs.length, 27);
  assert.equal(gs.filter((g) => g.kind === 'rij').length, 9);
  assert.equal(gs.filter((g) => g.kind === 'kolom').length, 9);
  assert.equal(gs.filter((g) => g.kind === 'blok').length, 9);
  assert.ok(gs.every((g) => g.cells.length === 9));
  const row0 = gs.find((g) => g.kind === 'rij' && g.cells.every(([r]) => r === 0));

  const board = p.solution.map((row) => row.slice());
  assert.equal(engine.groupValid(p, board, row0), true);

  const dup = board.map((row) => row.slice());
  dup[0][1] = dup[0][0];
  assert.equal(engine.groupValid(p, dup, row0), false);

  const hole = board.map((row) => row.slice());
  hole[0][3] = null;
  assert.equal(engine.groupValid(p, hole, row0), false);

  // Full row without duplicates that differs from the solution is still valid.
  const swapped = board.map((row) => row.slice());
  [swapped[0][0], swapped[0][1]] = [swapped[0][1], swapped[0][0]];
  assert.notDeepEqual(swapped[0], p.solution[0]);
  assert.equal(engine.groupValid(p, swapped, row0), true);
});

test('engine metadata', () => {
  assert.equal(engine.id, 'sudoku');
  assert.equal(engine.name, 'Sudoku');
  assert.deepEqual(engine.levels, ['Makkelijk', 'Gemiddeld', 'Moeilijk']);
  assert.deepEqual(engine.values({}), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(engine.pencil, true);
});
