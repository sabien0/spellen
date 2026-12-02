import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engine, countSolutions, combos } from '../js/games/kakuro.js';
import { mulberry32 } from '../js/core/rng.js';
import { neighbors4 } from '../js/core/grid.js';

const SIZE = [6, 8, 10];
const clone = (b) => b.map((row) => row.slice());

// Generated puzzles, shared by the tests that only read them.
const cache = new Map();
const gen = (level, seed) => {
  const key = `${level}:${seed}`;
  if (!cache.has(key)) cache.set(key, engine.generate(level, mulberry32(seed)));
  return cache.get(key);
};

// A puzzle from rows of space-separated tokens:
//   #        black cell without sums
//   7\       black cell, sum 7 down      \12   sum 12 across      7\12   both
//   .        empty white cell             5     white cell with a 5 on the board
function puzzleFrom(text, level = 1) {
  const rows = text.trim().split('\n').map((line) => line.trim().split(/\s+/));
  const blocked = rows.map((row) => row.map((t) => t === '#' || t.includes('\\')));
  const givens = rows.map((row) => row.map((t) => (/^\d$/.test(t) ? Number(t) : null)));
  const clues = [];
  rows.forEach((row, r) => row.forEach((t, c) => {
    if (!t.includes('\\')) return;
    const [d, a] = t.split('\\');
    const clue = { r, c };
    if (d) clue.down = Number(d);
    if (a) clue.across = Number(a);
    clues.push(clue);
  }));
  return { game: 'kakuro', level, rows: rows.length, cols: rows[0].length, blocked, clues, givens, solution: null };
}

// Runs as { dir, sum, cells } read from the clues.
function runsOf(p) {
  const runs = [];
  for (const cl of p.clues) {
    for (const [dir, dr, dc] of [['across', 0, 1], ['down', 1, 0]]) {
      if (cl[dir] === undefined) continue;
      const cells = [];
      for (let r = cl.r + dr, c = cl.c + dc; r < p.rows && c < p.cols && !p.blocked[r][c]; r += dr, c += dc) cells.push([r, c]);
      runs.push({ dir, sum: cl[dir], cells });
    }
  }
  return runs;
}

function assertValidLayout(p, n) {
  assert.equal(p.rows, n);
  assert.equal(p.cols, n);
  for (let k = 0; k < n; k++) {
    assert.equal(p.blocked[0][k], true, 'row 0 is blocked');
    assert.equal(p.blocked[k][0], true, 'column 0 is blocked');
  }
  // Point symmetric inside rows/columns 1..n-1.
  for (let r = 1; r < n; r++) for (let c = 1; c < n; c++) assert.equal(p.blocked[r][c], p.blocked[n - r][n - c], 'symmetry');
  // Every clue sits on a black cell and starts a run; every run start has a clue.
  const clueAt = new Map(p.clues.map((cl) => [`${cl.r},${cl.c}`, cl]));
  for (const cl of p.clues) assert.equal(p.blocked[cl.r][cl.c], true);
  const white = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (p.blocked[r][c]) {
        const cl = clueAt.get(`${r},${c}`) || {};
        assert.equal(cl.across !== undefined, c + 1 < n && !p.blocked[r][c + 1], `across clue at ${r},${c}`);
        assert.equal(cl.down !== undefined, r + 1 < n && !p.blocked[r + 1][c], `down clue at ${r},${c}`);
      } else {
        white.push([r, c]);
      }
    }
  }
  // Runs are 2..9 long; every white cell is in exactly one across and one down run.
  const runs = runsOf(p);
  const count = new Map();
  for (const run of runs) {
    assert.ok(run.cells.length >= 2 && run.cells.length <= 9, `run length ${run.cells.length}`);
    for (const [r, c] of run.cells) {
      const key = `${r},${c},${run.dir}`;
      count.set(key, (count.get(key) || 0) + 1);
    }
  }
  for (const [r, c] of white) {
    assert.equal(count.get(`${r},${c},across`), 1, `across run of ${r},${c}`);
    assert.equal(count.get(`${r},${c},down`), 1, `down run of ${r},${c}`);
  }
  // White cells are orthogonally connected.
  const key = ([r, c]) => r * n + c;
  const seen = new Set([key(white[0])]);
  const todo = [white[0]];
  while (todo.length) {
    const [r, c] = todo.pop();
    for (const nb of neighbors4(r, c, n, n)) {
      if (!p.blocked[nb[0]][nb[1]] && !seen.has(key(nb))) { seen.add(key(nb)); todo.push(nb); }
    }
  }
  assert.equal(seen.size, white.length, 'white cells not connected');
}

function assertValidSolution(p) {
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < p.cols; c++) {
      const v = p.solution[r][c];
      if (p.blocked[r][c]) assert.equal(v, null);
      else assert.ok(Number.isInteger(v) && v >= 1 && v <= 9);
    }
  }
  for (const run of runsOf(p)) {
    const vals = run.cells.map(([r, c]) => p.solution[r][c]);
    assert.equal(new Set(vals).size, vals.length, 'duplicate in a run');
    assert.equal(vals.reduce((a, b) => a + b, 0), run.sum, 'run sum');
  }
}

test('combos', () => {
  assert.deepEqual(combos(3, 2), [[1, 2]]);
  assert.deepEqual(combos(17, 2), [[8, 9]]);
  assert.equal(combos(10, 3).length, 4);
  assert.deepEqual(combos(10, 3), [[1, 2, 7], [1, 3, 6], [1, 4, 5], [2, 3, 5]]);
  assert.deepEqual(combos(45, 9), [[1, 2, 3, 4, 5, 6, 7, 8, 9]]);
  assert.deepEqual(combos(2, 2), []);
  assert.deepEqual(combos(18, 2), []);
});

for (const level of [1, 2, 3]) {
  for (let seed = 1; seed <= 5; seed++) {
    test(`generate level ${level} seed ${seed}: layout, unique, solvable at its level, valid solution`, () => {
      const p = gen(level, seed);
      const n = SIZE[level - 1];
      assert.equal(p.game, 'kakuro');
      assert.equal(p.level, level);
      assertValidLayout(p, n);
      assertValidSolution(p);
      let givens = 0;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const g = p.givens[r][c];
          if (g === null) continue;
          givens++;
          assert.equal(p.blocked[r][c], false);
          assert.equal(g, p.solution[r][c]);
        }
      }
      assert.ok(givens <= 3, `${givens} givens`);
      assert.equal(countSolutions(p), 1);
      const res = engine.solveLogically(p, level);
      assert.equal(res.solved, true);
      if (level === 1) assert.ok(res.hardest <= 1);
      else assert.equal(res.hardest, level);
      assert.deepEqual(res.board, p.solution);
    });
  }
}

test('generate is deterministic for the same seed', () => {
  const a = engine.generate(2, mulberry32(7));
  const b = engine.generate(2, mulberry32(7));
  assert.deepEqual(a, b);
});

test('generate level 3 seed 1 takes under 8 s', () => {
  const t0 = performance.now();
  engine.generate(3, mulberry32(1));
  assert.ok(performance.now() - t0 < 8000);
});

test('countSolutions: open puzzle has several solutions, conflicting givens none', () => {
  // 2×2 white cells: sums 10 across twice and 10 down twice have many fillings.
  const open = puzzleFrom(String.raw`
    #     10\   10\
    \10   .     .
    \10   .     .`);
  assert.equal(countSolutions(open, 2), 2);
  const unique = puzzleFrom(String.raw`
    #     3\    7\
    \4    .     .
    \6    .     .`);
  assert.equal(countSolutions(unique), 1);
  const dup = puzzleFrom(String.raw`
    #     3\    7\
    \4    1     1
    \6    .     .`);
  assert.equal(countSolutions(dup), 0);
  const tooBig = puzzleFrom(String.raw`
    #     3\    7\
    \4    3     .
    \6    .     .`);
  assert.equal(countSolutions(tooBig), 0);
});

// Solution:  1 3 / 2 4.
const SMALL = String.raw`
  #     3\    7\
  \4    .     .
  \6    .     .`;

test('nextStep: intersection with the exact reason', () => {
  const p = puzzleFrom(SMALL);
  assert.deepEqual(engine.nextStep(p, clone(p.givens)), {
    cell: [1, 1], value: 1, technique: 'intersection',
    reason: 'Alleen de 1 past in zowel de som omlaag als de som opzij.',
  });
});

test('nextStep: last-cell with the exact reason', () => {
  const p = puzzleFrom(SMALL);
  const board = clone(p.givens);
  board[1][1] = 1;
  assert.deepEqual(engine.nextStep(p, board), {
    cell: [2, 1], value: 2, technique: 'last-cell',
    reason: 'De rest van de som omlaag is al ingevuld, dus hier komt een 2.',
  });
  const across = clone(p.givens);
  across[1][2] = 3;
  across[2][2] = 4;
  assert.deepEqual(engine.nextStep(p, across), {
    cell: [1, 1], value: 1, technique: 'last-cell',
    reason: 'De rest van de som opzij is al ingevuld, dus hier komt een 1.',
  });
});

test('nextStep: unique-combo with the exact reason', () => {
  // Solution: 1 2 / 2 7 / 4 3. The 3 across only fits 1 and 2; the 2 below is taken.
  const p = puzzleFrom(String.raw`
    #     7\    12\
    \3    .     .
    \9    .     .
    \7    .     .`);
  const board = clone(p.givens);
  board[2][1] = 2;
  board[2][2] = 7;
  assert.deepEqual(engine.nextStep(p, board), {
    cell: [1, 1], value: 1, technique: 'unique-combo',
    reason: '3 in 2 vakjes kan alleen met 1 en 2. Dit vakje kan alleen nog een 1 zijn.',
  });
});

test('nextStep returns null on a full board and steps a single open cell', () => {
  const p = gen(1, 3);
  assert.equal(engine.nextStep(p, clone(p.solution)), null);
  const [r, c] = (() => {
    for (let rr = 0; rr < p.rows; rr++) for (let cc = 0; cc < p.cols; cc++) if (!p.blocked[rr][cc]) return [rr, cc];
    return null;
  })();
  const board = clone(p.solution);
  board[r][c] = null;
  const step = engine.nextStep(p, board);
  assert.deepEqual(step.cell, [r, c]);
  assert.equal(step.value, p.solution[r][c]);
  assert.equal(step.technique, 'last-cell');
});

const DIR = '(de som omlaag|de som opzij|een andere som \\(\\d+ (omlaag|opzij)\\))';
const LIST = '\\d( en \\d|(, \\d)+ en \\d)?';
const SINGLE = 'Dit vakje kan alleen nog een (\\d) zijn\\.';
const COMBO_ELIM = `Van de mogelijkheden voor ${DIR} (blijft alleen ${LIST}|blijven alleen de cijfers ${LIST}) over\\.`;
const PAIR = `Twee vakjes in ${DIR} delen \\d en \\d, dus vallen die (hier|in de andere vakjes van die som|daar in de andere vakjes) af\\.`;
const PREFIX = `(${COMBO_ELIM}|${PAIR}) `;
const REASON = {
  'last-cell': /^De rest van de som (omlaag|opzij) is al ingevuld, dus hier komt een (\d)\.$/,
  'unique-combo': new RegExp(`^\\d+ in \\d vakjes kan alleen met ${LIST}\\. ${SINGLE}$`),
  intersection: /^Alleen de (\d) past in zowel de som omlaag als de som opzij\.$/,
  'combo-elimination': new RegExp(`^${COMBO_ELIM} ${SINGLE}$`),
  'naked-pair': new RegExp(`^${PAIR} ${SINGLE}$`),
  'required-digit': new RegExp(`^(${PREFIX})?De (\\d) moet in de som (omlaag|opzij), en past alleen hier\\.$`),
  'sum-bounds': new RegExp(`^(${PREFIX})?Met wat er nog over is in de som (omlaag|opzij) kan dit vakje alleen een (\\d) zijn\\.$`),
};
const RANK = {
  'last-cell': 1, 'unique-combo': 1, intersection: 1,
  'combo-elimination': 2, 'naked-pair': 2,
  'required-digit': 3, 'sum-bounds': 3,
};

test('following nextStep solves generated puzzles with correct values and matching reasons', () => {
  const seen = new Set();
  for (const level of [1, 2, 3]) {
    for (let seed = 1; seed <= 5; seed++) {
      const p = gen(level, seed);
      const board = clone(p.givens);
      let open = 0;
      for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) if (!p.blocked[r][c] && board[r][c] === null) open++;
      let hardest = 0;
      while (open > 0) {
        const step = engine.nextStep(p, board);
        assert.ok(step, `level ${level} seed ${seed}: expected a step`);
        const [r, c] = step.cell;
        assert.equal(p.blocked[r][c], false);
        assert.equal(board[r][c], null);
        assert.equal(step.value, p.solution[r][c]);
        assert.ok(RANK[step.technique] <= level, step.technique);
        assert.match(step.reason, REASON[step.technique], step.reason);
        // The sentence about the filled cell names the filled value.
        const lastSentence = step.reason.split(/(?<=\.) /).pop();
        assert.equal(Number(lastSentence.match(/\d/)[0]), step.value, step.reason);
        hardest = Math.max(hardest, RANK[step.technique]);
        seen.add(step.technique);
        board[r][c] = step.value;
        open--;
      }
      if (level > 1) assert.equal(hardest, level, `level ${level} seed ${seed}`);
    }
  }
  for (const t of Object.keys(RANK)) assert.ok(seen.has(t), `technique ${t} never used`);
});

// Board states taken from generated puzzles, just before a step that needs the technique.
const FIXTURES = [
  {
    name: 'combo-elimination', level: 2,
    // 12 down: 3+9, 4+8 or 5+7. The top cell needs 17 - 3 = 8 or 9, the cell below is in 11 in 4 (1, 2, 3, 5).
    text: String.raw`
      #     #     #     11\   33\   12\   #     #
      #     #     20\20 3     .     .     #     #
      #     18\11 .     .     .     .     24\   10\
      \28   .     .     5     .     26\16 9     7
      \38   .     .     .     .     .     .     .
      \6    .     .     16\22 .     .     .     .
      #     #     \13   7     .     .     .     #
      #     #     \16   9     .     .     #     #`,
    step: { cell: [1, 5], value: 9, technique: 'combo-elimination',
      reason: 'Van de mogelijkheden voor de som omlaag blijft alleen 3 en 9 over. Dit vakje kan alleen nog een 9 zijn.' },
  },
  {
    name: 'naked-pair', level: 2,
    text: String.raw`
      #     #     38\   17\   #     #     #     #
      #     \16   7     9     #     10\   32\   16\
      #     24\14 6     8     7\20  .     .     .
      \4    1     3     11\12 .     .     4     .
      \32   .     .     .     .     .     .     .
      \28   .     .     .     4     15\4  3     1
      \17   .     .     .     \16   9     7     #
      #     #     #     #     \7    6     1     #`,
    step: { cell: [5, 3], value: 7, technique: 'naked-pair',
      reason: 'Twee vakjes in de som opzij delen 8 en 9, dus vallen die hier af. Dit vakje kan alleen nog een 7 zijn.' },
  },
  {
    name: 'required-digit', level: 3,
    text: String.raw`
      #     17\   9\    34\   #     17\   8\    #     #     #
      \15   9     2     4     24\13 8     5     #     13\   20\
      \29   8     1     6     2     9     3     \10   3     7
      #     \23   6     .     .     22\   24\   \16   7     9
      #     #     17\25 .     .     .     .     16\6  2     4
      #     23\31 .     .     .     .     .     2     1     #
      \16   9     7     \13   .     .     .     1     21\   #
      \11   .     .     #     15\   4\16  9     3     4     16\
      \9    .     .     \36   8     3     5     4     9     7
      #     #     #     \8    7     1     \23   6     8     9`,
    step: { cell: [4, 6], value: 1, technique: 'required-digit', reason: 'De 1 moet in de som omlaag, en past alleen hier.' },
  },
  {
    name: 'required-digit after an elimination in another sum', level: 3,
    text: String.raw`
      #     13\   35\   #     #     13\   15\   10\   14\   12\
      \14   5     9     #     \16   1     2     4     6     3
      \15   7     8     17\   17\32 5     4     6     8     9
      \25   1     5     2     8     3     6     21\   #     #
      #     \37   7     .     9     4     3     .     22\   #
      #     \7    6     1     30\   10\   4\3   .     .     #
      #     #     \32   .     9     .     1     .     .     15\
      #     16\   9\    8\37  .     4     3     .     .     .
      \19   7     .     .     6     1     #     \4    .     .
      \32   9     .     .     .     .     #     \8    .     .`,
    step: { cell: [9, 4], value: 8, technique: 'required-digit',
      reason: 'Van de mogelijkheden voor een andere som (8 omlaag) blijven alleen de cijfers 2, 3, 5 en 6 over. De 8 moet in de som opzij, en past alleen hier.' },
  },
  {
    name: 'sum-bounds', level: 3,
    text: String.raw`
      #     13\   35\   #     #     13\   15\   10\   14\   12\
      \14   .     .     #     \16   .     .     4     6     3
      \15   .     .     17\   17\32 .     .     6     8     9
      \25   .     .     .     .     .     .     21\   #     #
      #     \37   .     .     .     .     .     .     22\   #
      #     \7    .     .     30\   10\   4\3   .     .     #
      #     #     \32   .     9     .     1     .     .     15\
      #     16\   9\    8\37  .     4     3     .     .     .
      \19   7     .     .     6     1     #     \4    .     .
      \32   9     .     .     .     .     #     \8    .     .`,
    step: { cell: [1, 1], value: 5, technique: 'sum-bounds',
      reason: 'Met wat er nog over is in de som omlaag kan dit vakje alleen een 5 zijn.' },
  },
];

for (const fx of FIXTURES) {
  test(`nextStep: ${fx.name} with the exact reason, and nothing one level lower`, () => {
    const p = puzzleFrom(fx.text, fx.level);
    assert.deepEqual(engine.nextStep(p, clone(p.givens)), fx.step);
    assert.equal(engine.nextStep({ ...p, level: fx.level - 1 }, clone(p.givens)), null);
    // The board belongs to a puzzle with exactly one solution, and the step agrees with it.
    assert.equal(countSolutions(p), 1);
    const solved = engine.solveLogically(p, 3);
    assert.equal(solved.solved, true);
    assert.equal(solved.board[fx.step.cell[0]][fx.step.cell[1]], fx.step.value);
  });
}

test('nextStep at a lower level returns null where the puzzle needs more', () => {
  for (const level of [2, 3]) {
    const p = gen(level, 1);
    const lower = { ...p, level: level - 1 };
    const board = clone(p.givens);
    for (let step = engine.nextStep(lower, board); step; step = engine.nextStep(lower, board)) {
      board[step.cell[0]][step.cell[1]] = step.value;
    }
    assert.ok(board.some((row, r) => row.some((v, c) => !p.blocked[r][c] && v === null)));
    const step = engine.nextStep(p, board);
    assert.equal(RANK[step.technique], level, step.technique);
  }
});

test('nextStep does not throw or loop on boards with wrong values', () => {
  for (let seed = 1; seed <= 5; seed++) {
    for (const level of [1, 2, 3]) {
      const p = gen(level, seed);
      const board = clone(p.givens);
      let wrong = 0;
      for (let r = 0; r < p.rows && wrong < 3; r++) {
        for (let c = 0; c < p.cols && wrong < 3; c++) {
          if (!p.blocked[r][c] && board[r][c] === null) { board[r][c] = (p.solution[r][c] % 9) + 1; wrong++; }
        }
      }
      for (let k = 0; k < 120; k++) {
        const step = engine.nextStep(p, board);
        if (!step) break;
        assert.equal(board[step.cell[0]][step.cell[1]], null);
        assert.equal(typeof step.reason, 'string');
        board[step.cell[0]][step.cell[1]] = step.value;
      }
    }
  }
});

test('groups and groupValid', () => {
  const p = gen(1, 2);
  const gs = engine.groups(p);
  const runs = runsOf(p);
  assert.equal(gs.length, runs.length);
  assert.ok(gs.every((g) => g.kind === 'som'));
  const white = p.blocked.flat().filter((b) => !b).length;
  assert.equal(gs.reduce((s, g) => s + g.cells.length, 0), 2 * white);

  const board = clone(p.solution);
  for (const g of gs) assert.equal(engine.groupValid(p, board, g), true);

  const g = gs[0];
  const [r0, c0] = g.cells[0];
  const hole = clone(board);
  hole[r0][c0] = null;
  assert.equal(engine.groupValid(p, hole, g), false);
  const wrongSum = clone(board);
  wrongSum[r0][c0] = (board[r0][c0] % 9) + 1;
  assert.equal(engine.groupValid(p, wrongSum, g), false);
});

test('groupValid checks the sum and duplicates, not the solution', () => {
  const p = puzzleFrom(String.raw`
    #     10\   10\
    \10   .     .
    \10   .     .`);
  const top = engine.groups(p).find((g) => g.cells.every(([r]) => r === 1));
  assert.equal(engine.groupValid(p, [[null, null, null], [null, 3, 7], [null, null, null]], top), true);
  assert.equal(engine.groupValid(p, [[null, null, null], [null, 4, 6], [null, null, null]], top), true);
  assert.equal(engine.groupValid(p, [[null, null, null], [null, 5, 5], [null, null, null]], top), false);
  assert.equal(engine.groupValid(p, [[null, null, null], [null, 2, 7], [null, null, null]], top), false);
});

test('engine metadata', () => {
  assert.equal(engine.id, 'kakuro');
  assert.equal(engine.name, 'Kakuro');
  assert.deepEqual(engine.levels, ['Makkelijk', 'Gemiddeld', 'Moeilijk']);
  assert.deepEqual(engine.values({}), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(engine.pencil, true);
});
