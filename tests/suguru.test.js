import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engine, countSolutions } from '../js/games/suguru.js';
import { mulberry32 } from '../js/core/rng.js';
import { neighbors4, neighbors8 } from '../js/core/grid.js';

const SIZE = [5, 6, 7];
const clone = (b) => b.map((row) => row.slice());

// Regions as strings of region letters, givens as digits or '.'.
function puzzleFrom(regionRows, givenRows, level = 1) {
  const ids = new Map();
  const regions = regionRows.map((line) => [...line].map((ch) => {
    if (!ids.has(ch)) ids.set(ch, ids.size);
    return ids.get(ch);
  }));
  const givens = givenRows.map((line) => [...line].map((ch) => (ch === '.' ? null : Number(ch))));
  return { game: 'suguru', level, rows: regions.length, cols: regions[0].length, regions, givens, solution: null };
}

function regionCells(p) {
  const map = new Map();
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < p.cols; c++) {
      const id = p.regions[r][c];
      if (!map.has(id)) map.set(id, []);
      map.get(id).push([r, c]);
    }
  }
  return [...map.values()];
}

function assertValidLayout(p) {
  const regions = regionCells(p);
  for (const cells of regions) {
    assert.ok(cells.length >= 1 && cells.length <= 5, `region size ${cells.length}`);
    // Orthogonally connected.
    const key = ([r, c]) => r * p.cols + c;
    const inRegion = new Set(cells.map(key));
    const seen = new Set([key(cells[0])]);
    const todo = [cells[0]];
    while (todo.length) {
      const [r, c] = todo.pop();
      for (const nb of neighbors4(r, c, p.rows, p.cols)) {
        if (inRegion.has(key(nb)) && !seen.has(key(nb))) { seen.add(key(nb)); todo.push(nb); }
      }
    }
    assert.equal(seen.size, cells.length, 'region not connected');
  }
  assert.ok(regions.filter((cells) => cells.length === 1).length <= 2, 'more than 2 regions of size 1');
}

function assertValidSolution(p, b) {
  for (const cells of regionCells(p)) {
    const vals = cells.map(([r, c]) => b[r][c]).sort((x, y) => x - y);
    assert.deepEqual(vals, Array.from({ length: cells.length }, (_, k) => k + 1));
    if (cells.length === 1) assert.equal(b[cells[0][0]][cells[0][1]], 1);
  }
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < p.cols; c++) {
      for (const [nr, nc] of neighbors8(r, c, p.rows, p.cols)) assert.notEqual(b[r][c], b[nr][nc], 'equal neighbours');
    }
  }
}

for (const level of [1, 2, 3]) {
  for (let seed = 1; seed <= 5; seed++) {
    test(`generate level ${level} seed ${seed}: size, regions, unique, solvable at its level, valid solution`, () => {
      const p = engine.generate(level, mulberry32(seed));
      const n = SIZE[level - 1];
      assert.equal(p.game, 'suguru');
      assert.equal(p.level, level);
      assert.equal(p.rows, n);
      assert.equal(p.cols, n);
      assert.equal(p.regions.length, n);
      assert.ok(p.regions.every((row) => row.length === n && row.every(Number.isInteger)));
      assertValidLayout(p);
      assertValidSolution(p, p.solution);
      assert.equal(countSolutions(p), 1);
      const res = engine.solveLogically(p, level);
      assert.equal(res.solved, true);
      if (level === 1) assert.ok(res.hardest <= 1);
      else assert.equal(res.hardest, level);
      assert.deepEqual(res.board, p.solution);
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
  assert.deepEqual(a.regions, b.regions);
  assert.deepEqual(a.givens, b.givens);
});

test('generate takes well under 2 s per level', () => {
  for (const level of [1, 2, 3]) {
    const t0 = performance.now();
    engine.generate(level, mulberry32(11));
    assert.ok(performance.now() - t0 < 2000, `level ${level}`);
  }
});

test('countSolutions: empty layout has several solutions, conflicting givens none', () => {
  const p = puzzleFrom(['aabb', 'aabb'], ['....', '....']);
  assert.equal(countSolutions(p, 2), 2);
  assert.equal(countSolutions(p, 5), 5);
  const clash = puzzleFrom(['abbb', 'cbdd'], ['1...', '.1..']); // diagonal neighbours equal
  assert.equal(countSolutions(clash), 0);
  const outOfRange = puzzleFrom(['ab'], ['3.']); // region 'a' has 1 cell
  assert.equal(countSolutions(outOfRange), 0);
});

test('nextStep: naked single with the exact reason', () => {
  const p = puzzleFrom(['aaa'], ['1.3']);
  assert.deepEqual(engine.nextStep(p, clone(p.givens)), {
    cell: [0, 1], value: 2, technique: 'naked-single', reason: 'Dit vakje kan alleen nog een 2 zijn.',
  });
});

test('nextStep: hidden single with the exact reason', () => {
  // Region a (top row) needs a 1; the bottom-left 1 touches (0,0) and (0,1), so it must go in (0,2).
  // (A board fragment: only the first step matters here.)
  const p = puzzleFrom(['aaa', 'bbb'], ['...', '1..']);
  assert.deepEqual(engine.nextStep(p, clone(p.givens)), {
    cell: [0, 2], value: 1, technique: 'hidden-single', reason: 'In dit vlak kan de 1 alleen nog hier.',
  });
});

test('nextStep on a board with one open cell gives that cell and value', () => {
  const p = engine.generate(1, mulberry32(3));
  const board = clone(p.solution);
  board[2][3] = null;
  const step = engine.nextStep(p, board);
  assert.deepEqual(step.cell, [2, 3]);
  assert.equal(step.value, p.solution[2][3]);
  assert.ok(['naked-single', 'hidden-single'].includes(step.technique));
  assert.ok(step.reason.includes(String(step.value)));
});

test('nextStep returns null on a full board', () => {
  const p = engine.generate(2, mulberry32(3));
  assert.equal(engine.nextStep(p, clone(p.solution)), null);
});


// Elimination sentences, also the vaguer forms used when the hint cell lies further away.
const WHERE = '(dit vlak|het vlak ernaast|een ander vlak)';
const SINGLE = '(Dit vakje kan alleen nog een \\d zijn\\.|In dit vlak kan de \\d alleen nog hier\\.)';
const REASON = {
  'naked-single': /^Dit vakje kan alleen nog een \d zijn\.$/,
  'hidden-single': /^In dit vlak kan de \d alleen nog hier\.$/,
  'shared-neighbor': new RegExp(`^De (\\d) van (het vlak ernaast raakt (dit vakje altijd, dus valt de \\1 hier af|altijd (een vakje|twee vakjes|drie vakjes|vier vakjes) elders in dit vlak, dus kan de \\1 daar niet)|${WHERE} raakt altijd vakjes in een ander vlak, dus kan de \\1 daar niet)\\. ${SINGLE}$`),
  'naked-pair': new RegExp(`^Twee vakjes in (dit vlak delen \\d en \\d, dus vallen die (hier|in de andere vakjes van dit vlak) af|${WHERE} delen \\d en \\d, dus vallen die daar in de andere vakjes af)\\. ${SINGLE}$`),
  'hidden-pair': new RegExp(`^In ${WHERE} kunnen de \\d en de \\d alleen in twee vakjes, dus vallen daar de andere cijfers af\\. ${SINGLE}$`),
};
const RANK = { 'naked-single': 1, 'hidden-single': 1, 'shared-neighbor': 2, 'naked-pair': 2, 'hidden-pair': 3 };

test('following nextStep solves generated puzzles with correct values and exact reasons', () => {
  const seen = new Set();
  for (const level of [1, 2, 3]) {
    for (let seed = 1; seed <= 6; seed++) {
      const p = engine.generate(level, mulberry32(seed));
      const board = clone(p.givens);
      let open = board.flat().filter((v) => v === null).length;
      let hardest = 0;
      while (open > 0) {
        const step = engine.nextStep(p, board);
        assert.ok(step, `level ${level} seed ${seed}: expected a step`);
        const [r, c] = step.cell;
        assert.equal(board[r][c], null);
        assert.equal(step.value, p.solution[r][c]);
        assert.ok(RANK[step.technique] <= level, step.technique);
        // The reason explains step.technique, the hardest technique the step needed.
        assert.match(step.reason, REASON[step.technique], step.reason);
        // The single sentence names the filled value.
        assert.ok(step.reason.endsWith(`een ${step.value} zijn.`) || step.reason.endsWith(`de ${step.value} alleen nog hier.`), step.reason);
        hardest = Math.max(hardest, RANK[step.technique]);
        seen.add(step.technique);
        board[r][c] = step.value;
        open--;
      }
      if (level > 1) assert.equal(hardest, level, `level ${level} seed ${seed}`);
    }
  }
  assert.deepEqual([...seen].sort(), ['hidden-pair', 'hidden-single', 'naked-single', 'shared-neighbor']);
});

// Board states taken from generated puzzles, just before a step that needs the technique.
const FIXTURES = [
  {
    name: 'shared-neighbor (hier)', level: 2,
    regions: ['dddaaa', 'deccaa', 'eeccbb', 'eefcbb', 'gffhhh', 'gggghh'],
    board: ['21..1.', '......', '....4.', '...52.', '5..4..', '......'],
    step: { cell: [1, 1], value: 5, technique: 'shared-neighbor',
      reason: 'De 4 van het vlak ernaast raakt dit vakje altijd, dus valt de 4 hier af. Dit vakje kan alleen nog een 5 zijn.' },
  },
  {
    name: 'shared-neighbor (elders in dit vlak)', level: 2,
    regions: ['dddaaa', 'deccaa', 'eeccbb', 'eefcbb', 'gffhhh', 'gggghh'],
    board: ['213514', '454232', '.13141', '.42523', '5..415', '......'],
    step: { cell: [5, 0], value: 1, technique: 'shared-neighbor',
      reason: 'De 1 van het vlak ernaast raakt altijd twee vakjes elders in dit vlak, dus kan de 1 daar niet. In dit vlak kan de 1 alleen nog hier.' },
  },
  {
    name: 'naked-pair', level: 2,
    regions: ['kkgggbb', 'kjghhhb', 'jjffhhb', 'jiffdcb', 'iifddca', 'iieddca', 'eeeecca'],
    board: ['......4', '1415...', '323..45', '141....', '235...1', '512...2', '4351.13'],
    step: { cell: [5, 4], value: 2, technique: 'naked-pair',
      reason: 'Twee vakjes in dit vlak delen 3 en 4, dus vallen die hier af. Dit vakje kan alleen nog een 2 zijn.' },
  },
  {
    name: 'hidden-pair', level: 3,
    regions: ['hhhfaaa', 'hhgffaa', 'iigfedd', 'iigfedd', 'jigeeeb', 'jjgccbb', 'jjcccbb'],
    board: ['3...1..', '252...4', '314..3.', '525....', '143...5', '351.54.', '42..12.'],
    step: { cell: [3, 3], value: 1, technique: 'hidden-pair',
      reason: 'In het vlak ernaast kunnen de 1 en de 3 alleen in twee vakjes, dus vallen daar de andere cijfers af. Dit vakje kan alleen nog een 1 zijn.' },
  },
];

for (const fx of FIXTURES) {
  test(`nextStep: ${fx.name} with the exact reason, and nothing one level lower`, () => {
    const p = puzzleFrom(fx.regions, fx.board, fx.level);
    assert.deepEqual(engine.nextStep(p, clone(p.givens)), fx.step);
    assert.equal(engine.nextStep({ ...p, level: fx.level - 1 }, clone(p.givens)), null);
    // The board belongs to a puzzle with exactly one solution, and the step agrees with it.
    assert.equal(countSolutions(p), 1);
    assert.equal(engine.solveLogically(p, 3).board[fx.step.cell[0]][fx.step.cell[1]], fx.step.value);
  });
}

test('elimination hints only say "hier" when the eliminated cell is the hint cell', () => {
  let elsewhere = 0, here = 0;
  for (const level of [2, 3]) {
    for (let seed = 1; seed <= 6; seed++) {
      const p = engine.generate(level, mulberry32(seed));
      const board = clone(p.givens);
      for (let step = engine.nextStep(p, board); step; step = engine.nextStep(p, board)) {
        board[step.cell[0]][step.cell[1]] = step.value;
        const [elim, single] = step.reason.split(/(?<=\.) /);
        if (!single) continue;
        if (single.startsWith('In ')) {
          // Hidden single: the eliminations happened in other cells.
          elsewhere++;
          assert.ok(!/\bhier\b/.test(elim), step.reason);
        } else if (/\bhier af\b/.test(elim)) {
          here++;
        }
      }
    }
  }
  assert.ok(elsewhere > 0 && here > 0, `elsewhere ${elsewhere}, here ${here}`);
});

test('nextStep at level 1 returns null where a level-2 puzzle needs more', () => {
  const p = engine.generate(2, mulberry32(1));
  const board = clone(p.givens);
  for (let step = engine.nextStep({ ...p, level: 1 }, board); step; step = engine.nextStep({ ...p, level: 1 }, board)) {
    board[step.cell[0]][step.cell[1]] = step.value;
  }
  assert.ok(board.flat().includes(null));
  const step = engine.nextStep(p, board);
  assert.ok(['shared-neighbor', 'naked-pair'].includes(step.technique), step.technique);
});

test('nextStep does not throw or loop on boards with wrong values', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const p = engine.generate(2, mulberry32(seed));
    const board = clone(p.givens);
    // Put wrong values in the first three empty cells.
    let wrong = 0;
    for (let r = 0; r < p.rows && wrong < 3; r++) {
      for (let c = 0; c < p.cols && wrong < 3; c++) {
        if (board[r][c] === null) { board[r][c] = (p.solution[r][c] % 5) + 1; wrong++; }
      }
    }
    for (let k = 0; k < 60; k++) {
      const step = engine.nextStep(p, board);
      if (!step) break;
      assert.equal(board[step.cell[0]][step.cell[1]], null);
      assert.equal(typeof step.reason, 'string');
      board[step.cell[0]][step.cell[1]] = step.value;
    }
  }
});

test('groups and groupValid', () => {
  const p = engine.generate(1, mulberry32(2));
  const gs = engine.groups(p);
  assert.equal(gs.length, regionCells(p).length);
  assert.ok(gs.every((g) => g.kind === 'regio'));
  assert.equal(gs.reduce((s, g) => s + g.cells.length, 0), 25);

  const board = clone(p.solution);
  for (const g of gs) assert.equal(engine.groupValid(p, board, g), true);

  const big = gs.find((g) => g.cells.length >= 2);
  const [r0, c0] = big.cells[0];
  const hole = clone(board);
  hole[r0][c0] = null;
  assert.equal(engine.groupValid(p, hole, big), false);

  // A value above the region size is invalid.
  const outside = clone(board);
  outside[r0][c0] = big.cells.length + 1;
  assert.equal(engine.groupValid(p, outside, big), false);

  // A full, correct region that touches an equal value just outside it is invalid.
  const nb = neighbors8(r0, c0, p.rows, p.cols).find(([r, c]) => p.regions[r][c] !== p.regions[r0][c0]);
  const touching = clone(board);
  touching[nb[0]][nb[1]] = board[r0][c0];
  assert.equal(engine.groupValid(p, touching, big), false);
  // An empty cell next to the region does not matter.
  const emptyNext = clone(board);
  emptyNext[nb[0]][nb[1]] = null;
  assert.equal(engine.groupValid(p, emptyNext, big), true);
});

test('groupValid does not compare with the solution', () => {
  // Region a is the left column; either order of 1 and 2 is valid while the right column is empty.
  const p = puzzleFrom(['ab', 'ab'], ['..', '..']);
  const left = engine.groups(p).find((g) => g.cells.every(([, c]) => c === 0));
  assert.equal(engine.groupValid(p, [[1, null], [2, null]], left), true);
  assert.equal(engine.groupValid(p, [[2, null], [1, null]], left), true);
  assert.equal(engine.groupValid(p, [[1, 1], [2, null]], left), false);
});

test('engine metadata', () => {
  assert.equal(engine.id, 'suguru');
  assert.equal(engine.name, 'Suguru');
  assert.deepEqual(engine.levels, ['Makkelijk', 'Gemiddeld', 'Moeilijk']);
  assert.deepEqual(engine.values({}), [1, 2, 3, 4, 5]);
  assert.equal(engine.pencil, true);
});
