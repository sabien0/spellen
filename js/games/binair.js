import { shuffle } from '../core/rng.js';

// Binaire puzzel (Binairo/Takuzu). Rules: no three equal values next to each other in a
// row/column; every row/column has as many 0s as 1s; no two equal full rows or full columns.
// Cells are indexed i = r * n + c; values are 0, 1 or -1 (empty).

const SIZES = [6, 8, 10];

const LEVEL = { pair: 1, gap: 1, count: 1, 'count-advanced': 2, 'unique-line': 3 };

// LINES: 0..n-1 rows, n..2n-1 columns. Cached per size.
const LINE_CACHE = new Map();
function linesFor(n) {
  if (!LINE_CACHE.has(n)) {
    const lines = [];
    for (let r = 0; r < n; r++) lines.push({ kind: 'rij', n: r, cells: Array.from({ length: n }, (_, c) => r * n + c) });
    for (let c = 0; c < n; c++) lines.push({ kind: 'kolom', n: c, cells: Array.from({ length: n }, (_, r) => r * n + c) });
    LINE_CACHE.set(n, lines);
  }
  return LINE_CACHE.get(n);
}

const plural = (v) => (v === 0 ? 'nullen' : 'enen');

// ---------- state ----------

function stateFromBoard(board, n) {
  const vals = new Int8Array(n * n).fill(-1);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const v = board[r] && board[r][c];
      if (v === 0 || v === 1) vals[r * n + c] = v;
    }
  }
  return { n, vals, lines: linesFor(n) };
}

function toBoard(st) {
  const { n, vals } = st;
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (vals[r * n + c] < 0 ? null : vals[r * n + c])));
}

function counts(st, cells) {
  let zeros = 0, ones = 0;
  for (const i of cells) { if (st.vals[i] === 0) zeros++; else if (st.vals[i] === 1) ones++; }
  return [zeros, ones];
}

// ---------- techniques ----------
// Each finder returns { i, v, technique, reason } for one cell it can fill, or null.

function pair(st) {
  const { vals } = st;
  for (const { cells } of st.lines) {
    for (let k = 0; k + 1 < cells.length; k++) {
      const v = vals[cells[k]];
      if (v < 0 || vals[cells[k + 1]] !== v) continue;
      for (const j of [k - 1, k + 2]) {
        if (j >= 0 && j < cells.length && vals[cells[j]] < 0) {
          return { i: cells[j], v: 1 - v, technique: 'pair', reason: `Naast twee ${plural(v)} moet een ${1 - v} staan.` };
        }
      }
    }
  }
  return null;
}

function gap(st) {
  const { vals } = st;
  for (const { cells } of st.lines) {
    for (let k = 0; k + 2 < cells.length; k++) {
      const v = vals[cells[k]];
      if (v < 0 || vals[cells[k + 2]] !== v || vals[cells[k + 1]] >= 0) continue;
      return { i: cells[k + 1], v: 1 - v, technique: 'gap', reason: `Tussen twee ${plural(v)} moet een ${1 - v} staan.` };
    }
  }
  return null;
}

function count(st) {
  const half = st.n / 2;
  for (const { kind, cells } of st.lines) {
    const cnt = counts(st, cells);
    for (const v of [0, 1]) {
      if (cnt[v] !== half) continue;
      const i = cells.find((j) => st.vals[j] < 0);
      if (i !== undefined) {
        return { i, v: 1 - v, technique: 'count', reason: `Deze ${kind} heeft al genoeg ${plural(v)}, dus hier komt een ${1 - v}.` };
      }
    }
  }
  return null;
}

function hasTriple(line, v) {
  for (let k = 0; k + 2 < line.length; k++) if (line[k] === v && line[k + 1] === v && line[k + 2] === v) return true;
  return false;
}

// A line still needs exactly one more v. If putting that v in cell X forces all other empty
// cells to w and that makes three w's in a row, X must be w.
function countAdvanced(st) {
  const half = st.n / 2;
  for (const { cells } of st.lines) {
    const cnt = counts(st, cells);
    const empties = cells.filter((i) => st.vals[i] < 0);
    if (empties.length < 2) continue;
    for (const v of [0, 1]) {
      const w = 1 - v;
      if (half - cnt[v] !== 1 || half - cnt[w] !== empties.length - 1) continue;
      for (const x of empties) {
        const line = cells.map((i) => (st.vals[i] >= 0 ? st.vals[i] : i === x ? v : w));
        if (hasTriple(line, w)) {
          return { i: x, v: w, technique: 'count-advanced',
            reason: `Als hier een ${v} komt, moeten de overige ${plural(w)} ergens drie op een rij komen. Dus hier komt een ${w}.` };
        }
      }
    }
  }
  return null;
}

// A line with two empty cells needs one 0 and one 1. If a full line of the same kind matches all
// its filled cells, the arrangement equal to that line is forbidden, so the other one is right.
function uniqueLine(st) {
  const { n, vals, lines } = st;
  const half = n / 2;
  for (let a = 0; a < lines.length; a++) {
    const { kind, cells } = lines[a];
    const empties = [];
    for (let k = 0; k < n; k++) if (vals[cells[k]] < 0) empties.push(k);
    if (empties.length !== 2) continue;
    const cnt = counts(st, cells);
    if (cnt[0] !== half - 1 || cnt[1] !== half - 1) continue;
    const from = a < n ? 0 : n;
    for (let b = from; b < from + n; b++) {
      if (b === a) continue;
      const other = lines[b].cells;
      let match = true;
      for (let k = 0; k < n && match; k++) {
        const ov = vals[other[k]];
        if (ov < 0 || (vals[cells[k]] >= 0 && vals[cells[k]] !== ov)) match = false;
      }
      if (!match) continue;
      const k = empties[0];
      return { i: cells[k], v: 1 - vals[other[k]], technique: 'unique-line',
        reason: `Hier komt een ${1 - vals[other[k]]}, anders wordt deze ${kind} gelijk aan ${kind} ${lines[b].n + 1}.` };
    }
  }
  return null;
}

const TECHNIQUES = [[1, pair], [1, gap], [1, count], [2, countAdvanced], [3, uniqueLine]];

function findStep(st, maxLevel) {
  for (const [level, fn] of TECHNIQUES) {
    if (level > maxLevel) break;
    const s = fn(st);
    if (s) return s;
  }
  return null;
}

// ---------- solver ----------

function solveState(st, maxLevel) {
  let hardest = 0;
  const techniques = new Set();
  for (let s = findStep(st, maxLevel); s; s = findStep(st, maxLevel)) {
    st.vals[s.i] = s.v;
    techniques.add(s.technique);
    hardest = Math.max(hardest, LEVEL[s.technique]);
  }
  return { solved: st.vals.every((v) => v >= 0), hardest, techniques: [...techniques] };
}

function solveLogically(puzzle, maxLevel) {
  const st = stateFromBoard(puzzle.givens, puzzle.rows);
  const res = solveState(st, maxLevel);
  return { solved: res.solved, hardest: res.hardest, techniques: res.techniques, board: toBoard(st) };
}

function nextStep(puzzle, board) {
  const st = stateFromBoard(board, puzzle.rows);
  const s = findStep(st, puzzle.level);
  if (!s) return null;
  return { cell: [Math.floor(s.i / st.n), s.i % st.n], value: s.v, technique: s.technique, reason: s.reason };
}

// ---------- rows as bitmasks (bit c = value in column c) ----------

const ROW_CACHE = new Map();
// All rows of length n with n/2 ones and no three equal neighbours.
function validRows(n) {
  if (!ROW_CACHE.has(n)) {
    const full = (1 << n) - 1;
    const rows = [];
    for (let m = 0; m <= full; m++) {
      let ones = 0;
      for (let x = m; x; x >>= 1) ones += x & 1;
      if (ones !== n / 2) continue;
      const z = ~m & full;
      if ((m & (m >> 1) & (m >> 2)) || (z & (z >> 1) & (z >> 2))) continue;
      rows.push(m);
    }
    ROW_CACHE.set(n, rows);
  }
  return ROW_CACHE.get(n);
}

// Row-by-row backtracking over valid rows. options[r] lists the rows allowed in row r.
// onComplete(rows) is called for every grid that obeys all rules; return true to stop.
function searchGrids(n, options, onComplete) {
  const full = (1 << n) - 1;
  const half = n / 2;
  const chosen = [];
  const ones = new Int8Array(n);
  const used = new Set();
  const fits = (m, r) => {
    if (used.has(m)) return false;
    if (r >= 2) {
      const a = chosen[r - 2], b = chosen[r - 1];
      if ((a & b & m) || (~a & ~b & ~m & full)) return false;
    }
    for (let c = 0; c < n; c++) {
      const o = ones[c] + ((m >> c) & 1);
      if (o > half || (r + 1) - o > half) return false;
    }
    return true;
  };
  const columnsDistinct = () => {
    const cols = new Set();
    for (let c = 0; c < n; c++) {
      let col = 0;
      for (let r = 0; r < n; r++) col |= ((chosen[r] >> c) & 1) << r;
      cols.add(col);
    }
    return cols.size === n;
  };
  const go = (r) => {
    if (r === n) return columnsDistinct() ? onComplete(chosen) : false;
    for (const m of options[r]) {
      if (!fits(m, r)) continue;
      chosen.push(m); used.add(m);
      for (let c = 0; c < n; c++) ones[c] += (m >> c) & 1;
      const stop = go(r + 1);
      chosen.pop(); used.delete(m);
      for (let c = 0; c < n; c++) ones[c] -= (m >> c) & 1;
      if (stop) return true;
    }
    return false;
  };
  go(0);
}

export function countSolutions(puzzle, limit = 2) {
  const n = puzzle.rows;
  const options = [];
  for (let r = 0; r < n; r++) {
    const g = puzzle.givens[r];
    options.push(validRows(n).filter((m) => g.every((v, c) => v === null || v === undefined || ((m >> c) & 1) === v)));
  }
  let found = 0;
  searchGrids(n, options, () => ++found >= limit);
  return found;
}

// ---------- generator ----------

function fullGrid(n, rng) {
  const options = Array.from({ length: n }, () => shuffle(rng, validRows(n).slice()));
  let grid = null;
  searchGrids(n, options, (rows) => {
    grid = new Int8Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) grid[r * n + c] = (rows[r] >> c) & 1;
    return true;
  });
  return grid;
}

const MAX_ATTEMPTS = 40; // fresh full grids
const DIGS_PER_GRID = 5; // random removal orders tried per grid

function solvableAt(flat, n, level) {
  return solveState({ n, vals: Int8Array.from(flat), lines: linesFor(n) }, level);
}

// Remove givens in random order while the puzzle stays solvable with techniques up to `level`.
function dig(solution, n, level, rng) {
  const givens = Int8Array.from(solution);
  for (const i of shuffle(rng, Array.from({ length: n * n }, (_, k) => k))) {
    const a = givens[i];
    givens[i] = -1;
    if (!solvableAt(givens, n, level).solved) givens[i] = a;
  }
  return givens;
}

function boardFromFlat(flat, n) {
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (flat[r * n + c] < 0 ? null : flat[r * n + c])));
}

function generate(level, rng) {
  const n = SIZES[level - 1];
  let best = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const solution = fullGrid(n, rng);
    for (let d = 0; d < DIGS_PER_GRID; d++) {
      const givens = dig(solution, n, level, rng);
      const { hardest } = solvableAt(givens, n, level);
      const puzzle = { game: 'binair', level, rows: n, cols: n, givens: boardFromFlat(givens, n), solution: boardFromFlat(solution, n) };
      if (level === 1 ? hardest <= 1 : hardest === level) return puzzle;
      if (!best || hardest > best.hardest) best = { hardest, puzzle };
    }
  }
  return best.puzzle;
}

// ---------- groups ----------

function groups(puzzle) {
  const n = puzzle.rows;
  return linesFor(n).map((l) => ({ kind: l.kind, cells: l.cells.map((i) => [Math.floor(i / n), i % n]) }));
}

// Full, no three in a row, equal counts. Uniqueness between lines does not count here.
function groupValid(puzzle, board, group) {
  const line = group.cells.map(([r, c]) => board[r][c]);
  if (!line.every((v) => v === 0 || v === 1)) return false;
  if (hasTriple(line, 0) || hasTriple(line, 1)) return false;
  return line.filter((v) => v === 0).length * 2 === line.length;
}

export const engine = {
  id: 'binair',
  name: 'Binaire puzzel',
  levels: ['Makkelijk', 'Gemiddeld', 'Moeilijk'],
  values: () => [0, 1],
  pencil: false,
  generate,
  nextStep,
  solveLogically,
  groups,
  groupValid,
};
