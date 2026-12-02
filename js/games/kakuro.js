import { randInt, shuffle } from '../core/rng.js';
import { neighbors4 } from '../core/grid.js';

// Kakuro. Each across or down run of white cells adds up to the sum in the black clue cell
// before it, and holds no digit twice. Cells are indexed i = r * cols + c. Candidates are 9-bit
// masks (bit v-1 = digit v); a combination ("combo") is the mask of the digits a run uses.

const SIZES = [6, 8, 10];
const ALL = 0x1ff;

const bit = (v) => 1 << (v - 1);
const POP = new Uint8Array(512);
const MASK_SUM = new Uint8Array(512);
const DIGITS = Array.from({ length: 512 }, () => []);
for (let m = 1; m < 512; m++) {
  POP[m] = POP[m >> 1] + (m & 1);
  for (let v = 1; v <= 9; v++) if (m & bit(v)) { DIGITS[m].push(v); MASK_SUM[m] += v; }
}

// COMBOS[len][sum]: combo masks, in lexicographic order of their digits.
const lexCompare = (a, b) => {
  const x = DIGITS[a], y = DIGITS[b];
  for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] - y[k];
  return 0;
};
const COMBOS = Array.from({ length: 10 }, () => Array.from({ length: 46 }, () => []));
for (let m = 1; m < 512; m++) COMBOS[POP[m]][MASK_SUM[m]].push(m);
for (const byLen of COMBOS) for (const list of byLen) list.sort(lexCompare);

const combosOf = (sum, len) => (COMBOS[len] && COMBOS[len][sum]) || [];

export function combos(sum, len) {
  return combosOf(sum, len).map((m) => DIGITS[m].slice());
}

const LEVEL = {
  'last-cell': 1, 'unique-combo': 1, intersection: 1,
  'combo-elimination': 2, 'naked-pair': 2,
  'required-digit': 3, 'sum-bounds': 3,
};

// ---------- geometry ----------
// { rows, cols, N, white: open cell indices, runs: { sum, len, dir: 'opzij'|'omlaag', cells },
//   across / down: run index per cell (-1 if none) }

const GEO_CACHE = new WeakMap();

function buildGeometry(puzzle) {
  const { rows, cols, blocked } = puzzle;
  const N = rows * cols;
  const across = new Int16Array(N).fill(-1);
  const down = new Int16Array(N).fill(-1);
  const runs = [];
  const clues = [...puzzle.clues].sort((a, b) => a.r - b.r || a.c - b.c);
  for (const cl of clues) {
    for (const [key, dir, dr, dc, of] of [['across', 'opzij', 0, 1, across], ['down', 'omlaag', 1, 0, down]]) {
      if (!Number.isInteger(cl[key])) continue;
      const cells = [];
      for (let r = cl.r + dr, c = cl.c + dc; r < rows && c < cols && !blocked[r][c]; r += dr, c += dc) cells.push(r * cols + c);
      if (!cells.length) continue;
      for (const i of cells) of[i] = runs.length;
      runs.push({ sum: cl[key], len: cells.length, dir, cells });
    }
  }
  const white = [];
  for (let i = 0; i < N; i++) if (!blocked[Math.floor(i / cols)][i % cols]) white.push(i);
  return { rows, cols, N, white, runs, across, down };
}

function geometry(puzzle) {
  let geo = GEO_CACHE.get(puzzle.clues);
  if (!geo) {
    geo = buildGeometry(puzzle);
    GEO_CACHE.set(puzzle.clues, geo);
  }
  return geo;
}

// ---------- state ----------
// vals: placed digits; elim: candidates removed by eliminations. Everything else is derived from
// the placed digits by analyze().

function stateFromBoard(geo, board) {
  const vals = new Int8Array(geo.N);
  for (const i of geo.white) {
    const row = board[Math.floor(i / geo.cols)];
    const v = row && row[i % geo.cols];
    if (Number.isInteger(v) && v >= 1 && v <= 9) vals[i] = v;
  }
  return { geo, vals, elim: new Uint16Array(geo.N) };
}

const stateFromFlat = (geo, flat) => ({ geo, vals: Int8Array.from(flat), elim: new Uint16Array(geo.N) });

const runsOfCell = (geo, i) => [geo.across[i], geo.down[i]].filter((k) => k >= 0);

// Per run: placed mask P, placed sum s, open cells, the combos that contain the placed digits,
// and U, the digits those combos leave for the open cells. A cell's candidates are what both its
// runs allow, minus eliminations. A run with a repeated digit allows nothing.
function analyze(st) {
  const { geo, vals, elim } = st;
  const info = geo.runs.map((run) => {
    let P = 0, s = 0, dup = false;
    const open = [];
    for (const i of run.cells) {
      const v = vals[i];
      if (!v) { open.push(i); continue; }
      if (P & bit(v)) dup = true;
      P |= bit(v);
      s += v;
    }
    const list = dup ? [] : combosOf(run.sum, run.len).filter((C) => (C & P) === P);
    let U = 0;
    for (const C of list) U |= C;
    return { P, s, open, combos: list, U: U & ~P };
  });
  const cand = new Uint16Array(geo.N);
  for (const i of geo.white) {
    if (vals[i]) continue;
    let m = ALL & ~elim[i];
    for (const k of runsOfCell(geo, i)) m &= info[k].U;
    cand[i] = m;
  }
  return { info, cand };
}

function boardFromFlat(geo, flat) {
  return Array.from({ length: geo.rows }, (_, r) => Array.from({ length: geo.cols }, (_, c) => flat[r * geo.cols + c] || null));
}

// ---------- text ----------

const listDigits = (ds) => (ds.length === 1 ? `${ds[0]}` : `${ds.slice(0, -1).join(', ')} en ${ds[ds.length - 1]}`);
const nakedText = (v) => `Dit vakje kan alleen nog een ${v} zijn.`;

// How the hint cell h sees run k: a run through h is "de som opzij/omlaag", another one is named
// by its sum and direction.
function runPhrase(geo, k, h) {
  const run = geo.runs[k];
  return run.cells.includes(h) ? `de som ${run.dir}` : `een andere som (${run.sum} ${run.dir})`;
}

// ---------- singles (level 1) ----------

function lastCell(geo, A) {
  for (let k = 0; k < geo.runs.length; k++) {
    const { open, s } = A.info[k];
    if (open.length !== 1) continue;
    const i = open[0], v = geo.runs[k].sum - s;
    if (v >= 1 && v <= 9 && A.cand[i] === bit(v)) {
      return { i, v, technique: 'last-cell', text: `De rest van de som ${geo.runs[k].dir} is al ingevuld, dus hier komt een ${v}.` };
    }
  }
  return null;
}

// A naked single without eliminations: either one run of the cell has only one combo and the
// other digits of it are used, or only v fits what both runs allow.
function classifySingle(geo, A, i) {
  const v = DIGITS[A.cand[i]][0];
  const ks = runsOfCell(geo, i);
  let base = ALL;
  for (const k of ks) base &= ~A.info[k].P;
  for (const k of ks) {
    const run = geo.runs[k];
    const list = combosOf(run.sum, run.len);
    if (list.length === 1 && (list[0] & base) === bit(v)) {
      return { i, v, technique: 'unique-combo',
        text: `${run.sum} in ${run.len} vakjes kan alleen met ${listDigits(DIGITS[list[0]])}. ${nakedText(v)}` };
    }
  }
  return { i, v, technique: 'intersection', text: `Alleen de ${v} past in zowel de som omlaag als de som opzij.` };
}

// prefer: cells touched by the last elimination; a single there is explained by that elimination.
function findSingle(st, A, prefer) {
  const { geo, vals } = st;
  if (prefer) {
    for (const i of prefer) if (POP[A.cand[i]] === 1) return { i, v: DIGITS[A.cand[i]][0], technique: 'naked', text: nakedText(DIGITS[A.cand[i]][0]) };
  }
  const lc = lastCell(geo, A);
  if (lc) return lc;
  let first = null;
  for (const i of geo.white) {
    if (vals[i] || POP[A.cand[i]] !== 1) continue;
    const s = classifySingle(geo, A, i);
    if (s.technique === 'unique-combo') return s;
    if (!first) first = s;
  }
  return first;
}

// ---------- eliminations (level 2) ----------
// Each returns { technique, cells, say } after removing candidates, or null. say(h) is the Dutch
// sentence for hint cell h: "hier" only when h itself lost candidates.

// Can the open cells take the digits of mask, each a different one from its candidates?
function matchable(mask, open, cand) {
  if (POP[mask] !== open.length) return false;
  const go = (k, rest) => {
    if (k === open.length) return true;
    for (const v of DIGITS[rest & cand[open[k]]]) if (go(k + 1, rest & ~bit(v))) return true;
    return false;
  };
  return go(0, mask);
}

const liveCombos = (inf, cand) => inf.combos.filter((C) => matchable(C & ~inf.P, inf.open, cand));

function comboElimination(st, A) {
  const { geo } = st;
  for (let k = 0; k < geo.runs.length; k++) {
    const inf = A.info[k];
    if (inf.open.length < 2) continue;
    const live = liveCombos(inf, A.cand);
    if (!live.length) continue; // contradiction on the board: nothing truthful to explain
    let union = 0;
    for (const C of live) union |= C;
    union &= ~inf.P;
    const touched = inf.open.filter((i) => A.cand[i] & ~union);
    if (!touched.length) continue;
    for (const i of touched) st.elim[i] |= A.cand[i] & ~union;
    const what = live.length === 1
      ? `blijft alleen ${listDigits(DIGITS[live[0]])} over`
      : `blijven alleen de cijfers ${listDigits(DIGITS[union])} over`;
    return { technique: 'combo-elimination', cells: touched,
      say: (h) => `Van de mogelijkheden voor ${runPhrase(geo, k, h)} ${what}.` };
  }
  return null;
}

function nakedPair(st, A) {
  const { geo } = st;
  for (let k = 0; k < geo.runs.length; k++) {
    const open = A.info[k].open;
    for (let a = 0; a < open.length; a++) {
      const m = A.cand[open[a]];
      if (POP[m] !== 2) continue;
      for (let b = a + 1; b < open.length; b++) {
        if (A.cand[open[b]] !== m) continue;
        const touched = open.filter((i) => i !== open[a] && i !== open[b] && (A.cand[i] & m));
        if (!touched.length) continue;
        for (const i of touched) st.elim[i] |= m;
        const [x, y] = DIGITS[m];
        return { technique: 'naked-pair', cells: touched,
          say: (h) => {
            const start = `Twee vakjes in ${runPhrase(geo, k, h)} delen ${x} en ${y}, dus vallen die`;
            if (touched.includes(h)) return `${start} hier af.`;
            if (geo.runs[k].cells.includes(h)) return `${start} in de andere vakjes van die som af.`;
            return `${start} daar in de andere vakjes af.`;
          } };
      }
    }
  }
  return null;
}

const ELIMINATIONS = [comboElimination, nakedPair];

function findElimination(st, A) {
  for (const fn of ELIMINATIONS) {
    const e = fn(st, A);
    if (e) return e;
  }
  return null;
}

// ---------- placements (level 3) ----------

// A digit every possible combo of the run needs, that only one open cell can take.
function requiredDigit(geo, A) {
  for (let k = 0; k < geo.runs.length; k++) {
    const inf = A.info[k];
    if (inf.open.length < 2) continue;
    const live = liveCombos(inf, A.cand);
    if (!live.length) continue;
    let req = ALL;
    for (const C of live) req &= C;
    for (const v of DIGITS[req & ~inf.P]) {
      const holders = inf.open.filter((i) => A.cand[i] & bit(v));
      if (holders.length === 1) {
        return { i: holders[0], v, run: k, technique: 'required-digit', text: `De ${v} moet in de som ${geo.runs[k].dir}, en past alleen hier.` };
      }
    }
  }
  return null;
}

// Bounds on what the cells can add up to with different digits, none of them v: each cell at
// least its smallest candidate, and together at least the smallest digits they can use (likewise
// for the largest). Null when they cannot be filled.
function sumRange(cells, cand, v) {
  let lo = 0, hi = 0, union = 0;
  for (const j of cells) {
    const m = cand[j] & ~bit(v);
    if (!m) return null;
    const ds = DIGITS[m];
    lo += ds[0];
    hi += ds[ds.length - 1];
    union |= m;
  }
  const ds = DIGITS[union], k = cells.length;
  if (ds.length < k) return null;
  let low = 0, high = 0;
  for (let j = 0; j < k; j++) { low += ds[j]; high += ds[ds.length - 1 - j]; }
  return [Math.max(lo, low), Math.min(hi, high)];
}

// The other open cells of the run can only add up to between their smallest and largest total,
// so only one digit of this cell leaves a remainder they can make.
function sumBounds(geo, A) {
  for (let k = 0; k < geo.runs.length; k++) {
    const inf = A.info[k];
    if (inf.open.length < 2) continue;
    const rest = geo.runs[k].sum - inf.s;
    for (const i of inf.open) {
      if (POP[A.cand[i]] < 2) continue;
      const others = inf.open.filter((j) => j !== i);
      const fits = DIGITS[A.cand[i]].filter((v) => {
        const range = sumRange(others, A.cand, v);
        return range !== null && rest - v >= range[0] && rest - v <= range[1];
      });
      if (fits.length === 1) {
        return { i, v: fits[0], run: k, technique: 'sum-bounds',
          text: `Met wat er nog over is in de som ${geo.runs[k].dir} kan dit vakje alleen een ${fits[0]} zijn.` };
      }
    }
  }
  return null;
}

function findPlacement(geo, A) {
  return requiredDigit(geo, A) || sumBounds(geo, A);
}

// ---------- solver ----------

function solveState(st, maxLevel) {
  const { geo, vals } = st;
  let hardest = 0;
  const techniques = new Set();
  for (;;) {
    const A = analyze(st);
    let p = findSingle(st, A);
    if (!p && maxLevel >= 2) {
      const e = findElimination(st, A);
      if (e) {
        techniques.add(e.technique);
        hardest = Math.max(hardest, LEVEL[e.technique]);
        continue;
      }
    }
    if (!p && maxLevel >= 3) p = findPlacement(geo, A);
    if (!p) break;
    vals[p.i] = p.v;
    techniques.add(p.technique);
    hardest = Math.max(hardest, LEVEL[p.technique]);
  }
  return { solved: geo.white.every((i) => vals[i] > 0), hardest, techniques: [...techniques] };
}

function solveLogically(puzzle, maxLevel) {
  const geo = geometry(puzzle);
  const st = stateFromBoard(geo, puzzle.givens);
  const res = solveState(st, maxLevel);
  return { solved: res.solved, hardest: res.hardest, techniques: res.techniques, board: boardFromFlat(geo, st.vals) };
}

// All eliminations are level 2, so a single found after eliminations is explained by the last
// one: it touched the hint cell. A level-3 placement that needs no elimination comes without
// one; otherwise it is explained by the last elimination in its own run.
function nextStep(puzzle, board) {
  const geo = geometry(puzzle);
  const st = stateFromBoard(geo, board);
  if (geo.white.every((i) => st.vals[i])) return null;
  const level = puzzle.level;
  const elims = [];
  let plain = null; // level-3 placement on the board as given
  const step = (p, technique, why) => ({
    cell: [Math.floor(p.i / geo.cols), p.i % geo.cols],
    value: p.v,
    technique,
    reason: why ? `${why.say(p.i)} ${p.text}` : p.text,
  });
  for (;;) {
    const A = analyze(st);
    const last = elims[elims.length - 1];
    const s = findSingle(st, A, last && last.cells);
    if (s) return last ? step(s, last.technique, last) : step(s, s.technique);
    if (level >= 3 && !elims.length) plain = findPlacement(geo, A);
    if (level >= 2) {
      const e = findElimination(st, A);
      if (e) { elims.push(e); continue; }
    }
    if (plain) return step(plain, plain.technique);
    if (level >= 3) {
      const p = findPlacement(geo, A);
      if (p) {
        const runCells = geo.runs[p.run].cells;
        const why = elims.slice().reverse().find((e) => e.cells.some((i) => runCells.includes(i)));
        return step(p, p.technique, why);
      }
    }
    return null;
  }
}

// ---------- backtracking (tests) ----------

// True when every run is full, has no repeated digit and adds up to its sum.
function runsComplete(geo, vals) {
  return geo.runs.every((run) => {
    let m = 0, s = 0;
    for (const i of run.cells) {
      const v = vals[i];
      if (!v || (m & bit(v))) return false;
      m |= bit(v);
      s += v;
    }
    return s === run.sum;
  });
}

export function countSolutions(puzzle, limit = 2) {
  const geo = geometry(puzzle);
  const vals = new Int8Array(geo.N);
  for (const i of geo.white) {
    const v = puzzle.givens[Math.floor(i / geo.cols)][i % geo.cols];
    if (v === null || v === undefined) continue;
    if (!Number.isInteger(v) || v < 1 || v > 9) return 0;
    vals[i] = v;
  }
  const st = { geo, vals, elim: new Uint16Array(geo.N) };
  let count = 0;
  const search = () => {
    const { cand } = analyze(st);
    let best = -1, bestPop = 10;
    for (const i of geo.white) {
      if (vals[i]) continue;
      if (POP[cand[i]] < bestPop) { best = i; bestPop = POP[cand[i]]; if (bestPop <= 1) break; }
    }
    if (best < 0) {
      if (runsComplete(geo, vals)) count++;
      return;
    }
    for (const v of DIGITS[cand[best]]) {
      vals[best] = v;
      search();
      vals[best] = 0;
      if (count >= limit) return;
    }
  };
  search();
  return count;
}

// ---------- generator ----------

// Share of the inner cells that start out black, before cells in runs of one are blacked too.
const BLACK_SHARE = [0.2, 0.22, 0.24];
const MIN_WHITE_SHARE = 0.5;
const MAX_PATTERNS = 200;

// Inner cells are rows/columns 1..n-1; (r, c) mirrors to (n - r, n - c).
function randomPattern(n, level, rng) {
  const m = n - 1;
  for (let k = 0; k < MAX_PATTERNS; k++) {
    const blocked = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => r === 0 || c === 0));
    const black = (r, c) => { blocked[r][c] = true; blocked[n - r][n - c] = true; };
    const pairs = Math.round((m * m * BLACK_SHARE[level - 1]) / 2);
    for (let p = 0; p < pairs; p++) black(1 + randInt(rng, m), 1 + randInt(rng, m));
    const runLength = (r, c, dr, dc) => {
      let len = 1;
      for (let rr = r + dr, cc = c + dc; rr < n && cc < n && !blocked[rr][cc]; rr += dr, cc += dc) len++;
      for (let rr = r - dr, cc = c - dc; rr >= 0 && cc >= 0 && !blocked[rr][cc]; rr -= dr, cc -= dc) len++;
      return len;
    };
    for (let changed = true; changed;) {
      changed = false;
      for (let r = 1; r < n; r++) {
        for (let c = 1; c < n; c++) {
          if (!blocked[r][c] && (runLength(r, c, 0, 1) < 2 || runLength(r, c, 1, 0) < 2)) { black(r, c); changed = true; }
        }
      }
    }
    const white = [];
    for (let r = 1; r < n; r++) for (let c = 1; c < n; c++) if (!blocked[r][c]) white.push([r, c]);
    if (white.length < m * m * MIN_WHITE_SHARE) continue;
    const seen = new Set([white[0][0] * n + white[0][1]]);
    const todo = [white[0]];
    while (todo.length) {
      const [r, c] = todo.pop();
      for (const [nr, nc] of neighbors4(r, c, n, n)) {
        if (!blocked[nr][nc] && !seen.has(nr * n + nc)) { seen.add(nr * n + nc); todo.push([nr, nc]); }
      }
    }
    if (seen.size === white.length) return blocked;
  }
  return null;
}

// Clue cells: black cells with a white cell to the right or below. Sums come from the filled grid.
function cluesFor(blocked, flat) {
  const n = blocked.length;
  const clues = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!blocked[r][c]) continue;
      const clue = { r, c };
      for (const [key, dr, dc] of [['down', 1, 0], ['across', 0, 1]]) {
        let s = 0;
        for (let rr = r + dr, cc = c + dc; rr < n && cc < n && !blocked[rr][cc]; rr += dr, cc += dc) s += flat ? flat[rr * n + cc] : 1;
        if (s) clue[key] = s;
      }
      if (clue.down !== undefined || clue.across !== undefined) clues.push(clue);
    }
  }
  return clues;
}

const FILL_NODE_LIMIT = 20000;

// Random digits, no digit twice in a run.
function randomFill(geo, rng) {
  const vals = new Int8Array(geo.N);
  const used = new Uint16Array(geo.runs.length);
  let nodes = 0;
  const go = (k) => {
    if (k === geo.white.length) return true;
    if (++nodes > FILL_NODE_LIMIT) return false;
    const i = geo.white[k], a = geo.across[i], d = geo.down[i];
    for (const v of shuffle(rng, DIGITS[ALL & ~used[a] & ~used[d]].slice())) {
      vals[i] = v; used[a] |= bit(v); used[d] |= bit(v);
      if (go(k + 1)) return true;
      vals[i] = 0; used[a] &= ~bit(v); used[d] &= ~bit(v);
    }
    return false;
  };
  return go(0) ? vals : null;
}

const MAX_ATTEMPTS = 60;
const MAX_GIVENS = 3;
const TUNE_STEPS = [300, 800, 1500]; // digit changes tried per fill, per level

// How far the solver gets from an empty board with techniques up to `level`.
function progress(geo, level) {
  const st = stateFromFlat(geo, new Int8Array(geo.N));
  const res = solveState(st, level);
  let placed = 0;
  for (const i of geo.white) if (st.vals[i]) placed++;
  return { placed, solved: res.solved, st };
}

// A random fill almost never gives a puzzle with one solution, so change one digit at a time
// (keeping each run free of repeats, with its sum following the digits) and keep a change when
// the solver gets at least as far at `level`. Once it solves the puzzle, keep changes that leave
// the level below no further, until the level below no longer solves it.
// geo is a private geometry whose run sums are changed in place. Returns true when it reached
// the goal; vals then holds the fill.
function tuneFill(geo, vals, level, rng) {
  for (const run of geo.runs) run.sum = run.cells.reduce((t, i) => t + vals[i], 0);
  const score = () => {
    const at = progress(geo, level);
    const below = level > 1 && at.solved ? progress(geo, level - 1) : null;
    return { at, key: at.placed * 1000 - (below ? below.placed : 0), done: at.solved && !(below && below.solved) };
  };
  let cur = score();
  for (let step = 0; step < TUNE_STEPS[level - 1]; step++) {
    if (cur.done) return true;
    // Change a cell where the solver got stuck; once solved, any cell.
    let pool = geo.white.filter((i) => !cur.at.st.vals[i]);
    if (!pool.length) pool = geo.white;
    const i = pool[randInt(rng, pool.length)];
    const a = geo.across[i], d = geo.down[i];
    let used = 0;
    for (const j of geo.runs[a].cells) if (j !== i) used |= bit(vals[j]);
    for (const j of geo.runs[d].cells) if (j !== i) used |= bit(vals[j]);
    const free = DIGITS[ALL & ~used & ~bit(vals[i])];
    if (!free.length) continue;
    const old = vals[i], v = free[randInt(rng, free.length)];
    const change = (to) => {
      geo.runs[a].sum += to - vals[i];
      geo.runs[d].sum += to - vals[i];
      vals[i] = to;
    };
    change(v);
    const next = score();
    if (next.key >= cur.key) cur = next;
    else change(old);
  }
  return cur.done;
}

// The open cell with the most candidates where the solver got stuck (ties at random).
function stuckCell(st, rng) {
  const { cand } = analyze(st);
  let best = -1, picks = [];
  for (const i of st.geo.white) {
    if (st.vals[i]) continue;
    const p = POP[cand[i]];
    if (p > best) { best = p; picks = [i]; } else if (p === best) picks.push(i);
  }
  return picks[randInt(rng, picks.length)];
}

function generate(level, rng) {
  const n = SIZES[level - 1];
  let best = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const blocked = randomPattern(n, level, rng);
    if (!blocked) continue;
    const work = buildGeometry({ rows: n, cols: n, blocked, clues: cluesFor(blocked, null) });
    const solution = randomFill(work, rng);
    if (!solution) continue;
    tuneFill(work, solution, level, rng);
    const puzzle = { game: 'kakuro', level, rows: n, cols: n, blocked, clues: cluesFor(blocked, solution) };
    const geo = geometry(puzzle);
    const givens = new Int8Array(geo.N);
    let res;
    for (let added = 0; ; added++) {
      const st = stateFromFlat(geo, givens);
      res = solveState(st, level);
      if (res.solved || added === MAX_GIVENS) break;
      const i = stuckCell(st, rng);
      givens[i] = solution[i];
    }
    if (!res.solved) continue;
    puzzle.givens = boardFromFlat(geo, givens);
    puzzle.solution = boardFromFlat(geo, solution);
    if (level === 1 ? res.hardest <= 1 : res.hardest === level) return puzzle;
    if (!best || res.hardest > best.hardest) best = { hardest: res.hardest, puzzle };
  }
  if (!best) throw new Error('kakuro: geen puzzel gevonden');
  return best.puzzle;
}

// ---------- groups ----------

function groups(puzzle) {
  const geo = geometry(puzzle);
  return geo.runs.map((run) => ({ kind: 'som', cells: run.cells.map((i) => [Math.floor(i / geo.cols), i % geo.cols]) }));
}

// Full, no digit twice, and the right sum. Never compares with the solution.
function groupValid(puzzle, board, group) {
  const geo = geometry(puzzle);
  const [[r0, c0], [r1]] = group.cells;
  const i0 = r0 * geo.cols + c0;
  const k = r1 === r0 ? geo.across[i0] : geo.down[i0];
  if (k < 0) return false;
  let m = 0, s = 0;
  for (const [r, c] of group.cells) {
    const v = board[r][c];
    if (!Number.isInteger(v) || v < 1 || v > 9 || (m & bit(v))) return false;
    m |= bit(v);
    s += v;
  }
  return s === geo.runs[k].sum;
}

export const engine = {
  id: 'kakuro',
  name: 'Kakuro',
  levels: ['Makkelijk', 'Gemiddeld', 'Moeilijk'],
  values: () => [1, 2, 3, 4, 5, 6, 7, 8, 9],
  pencil: true,
  generate,
  nextStep,
  solveLogically,
  groups,
  groupValid,
};
