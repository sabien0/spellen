import { randInt, shuffle } from '../core/rng.js';
import { neighbors4, neighbors8 } from '../core/grid.js';

// Suguru. Rules: a region ("vlak") of n cells holds 1..n; touching cells (also diagonally)
// never hold the same value. Cells are indexed i = r * cols + c. Candidates are 5-bit masks
// (bit v-1 = value v).

const SIZES = [5, 6, 7];
const MAX_REGION = 5;
const MAX_SINGLETONS = 2;

const bit = (v) => 1 << (v - 1);
const POP = new Uint8Array(32);
for (let m = 1; m < 32; m++) POP[m] = POP[m >> 1] + (m & 1);
const DIGITS = Array.from({ length: 32 }, (_, m) => {
  const out = [];
  for (let v = 1; v <= MAX_REGION; v++) if (m & bit(v)) out.push(v);
  return out;
});

const LEVEL = {
  'naked-single': 1, 'hidden-single': 1,
  'shared-neighbor': 2, 'naked-pair': 2,
  'hidden-pair': 3,
};

// ---------- geometry ----------
// { rows, cols, N, regionOf: Int16Array, regions: cell lists, full: mask per region,
//   neigh: 8-neighbours per cell, peers: neighbours plus region mates,
//   touchers: per region the outside cells j touching it, with mask bit k set when j touches cells[k] }

const GEO_CACHE = new WeakMap();

function buildGeometry(rows, cols, regionIds) {
  const N = rows * cols;
  const index = new Map();
  const regionOf = new Int16Array(N);
  const regions = [];
  for (let i = 0; i < N; i++) {
    const id = regionIds[Math.floor(i / cols)][i % cols];
    if (!index.has(id)) { index.set(id, regions.length); regions.push([]); }
    regionOf[i] = index.get(id);
    regions[regionOf[i]].push(i);
  }
  const full = regions.map((cells) => (1 << Math.min(cells.length, MAX_REGION)) - 1);
  const neigh = Array.from({ length: N }, (_, i) => neighbors8(Math.floor(i / cols), i % cols, rows, cols).map(([r, c]) => r * cols + c));
  const peers = Array.from({ length: N }, (_, i) => {
    const s = new Set(neigh[i]);
    for (const j of regions[regionOf[i]]) if (j !== i) s.add(j);
    return [...s];
  });
  const touchers = regions.map((cells, reg) => {
    const mask = new Map();
    cells.forEach((i, k) => {
      for (const j of neigh[i]) if (regionOf[j] !== reg) mask.set(j, (mask.get(j) || 0) | (1 << k));
    });
    return [...mask].map(([j, m]) => ({ j, mask: m }));
  });
  return { rows, cols, N, regionOf, regions, full, neigh, peers, touchers };
}

function geometry(puzzle) {
  let geo = GEO_CACHE.get(puzzle.regions);
  if (!geo) {
    geo = buildGeometry(puzzle.rows, puzzle.cols, puzzle.regions);
    GEO_CACHE.set(puzzle.regions, geo);
  }
  return geo;
}

// ---------- state ----------

function stateFromBoard(geo, board) {
  const { N, cols } = geo;
  const vals = new Int8Array(N);
  for (let i = 0; i < N; i++) {
    const v = board[Math.floor(i / cols)] && board[Math.floor(i / cols)][i % cols];
    if (Number.isInteger(v) && v >= 1 && v <= MAX_REGION) vals[i] = v;
  }
  return stateFromFlat(geo, vals);
}

function stateFromFlat(geo, flat) {
  const vals = Int8Array.from(flat);
  const cand = new Uint8Array(geo.N);
  for (let i = 0; i < geo.N; i++) {
    if (vals[i]) continue;
    let m = geo.full[geo.regionOf[i]];
    for (const p of geo.peers[i]) if (vals[p]) m &= ~bit(vals[p]);
    cand[i] = m;
  }
  return { geo, vals, cand };
}

function place(st, i, v) {
  st.vals[i] = v;
  st.cand[i] = 0;
  const b = ~bit(v);
  for (const p of st.geo.peers[i]) st.cand[p] &= b;
}

function boardFromFlat(geo, flat) {
  return Array.from({ length: geo.rows }, (_, r) => Array.from({ length: geo.cols }, (_, c) => flat[r * geo.cols + c] || null));
}

// ---------- singles ----------

function nakedSingleAt(st, i) {
  return !st.vals[i] && POP[st.cand[i]] === 1 ? { i, v: DIGITS[st.cand[i]][0], technique: 'naked-single' } : null;
}

function hiddenSingleIn(st, reg) {
  const cells = st.geo.regions[reg];
  let once = 0, twice = 0;
  for (const i of cells) { twice |= once & st.cand[i]; once |= st.cand[i]; }
  const only = once & ~twice;
  if (!only) return null;
  const v = DIGITS[only][0];
  return { i: cells.find((i) => st.cand[i] & bit(v)), v, technique: 'hidden-single' };
}

// prefer: optional list of cells touched by the last elimination; singles there come first.
function findSingle(st, prefer) {
  const { N, regionOf, regions } = st.geo;
  if (prefer) {
    for (const i of prefer) { const s = nakedSingleAt(st, i); if (s) return s; }
    for (const reg of new Set(prefer.map((i) => regionOf[i]))) { const s = hiddenSingleIn(st, reg); if (s) return s; }
  }
  for (let i = 0; i < N; i++) { const s = nakedSingleAt(st, i); if (s) return s; }
  for (let reg = 0; reg < regions.length; reg++) { const s = hiddenSingleIn(st, reg); if (s) return s; }
  return null;
}

function singleText(s) {
  if (s.technique === 'naked-single') return `Dit vakje kan alleen nog een ${s.v} zijn.`;
  return `In dit vlak kan de ${s.v} alleen nog hier.`;
}

// ---------- eliminations ----------
// Each finder returns { technique, cells, say } after removing candidates, or null if nothing changed.
// say(hint) gives the Dutch sentence for the hint cell `hint`: "hier" only when the hint cell
// itself lost candidates, otherwise the sentence says where the candidates were removed.
// A single found right after an elimination was created by it: a naked single sits in a touched
// cell, a hidden single in a region that contains a touched cell.

const COUNT_WORDS = ['', 'een vakje', 'twee vakjes', 'drie vakjes', 'vier vakjes'];

// How the hint cell sees region reg: its own region, a region touching it, or one further away.
function regionPhrase(geo, reg, hint) {
  if (geo.regionOf[hint] === reg) return 'dit vlak';
  return geo.neigh[hint].some((j) => geo.regionOf[j] === reg) ? 'het vlak ernaast' : 'een ander vlak';
}

function eliminate(st, cells, mask) {
  const touched = [];
  for (const i of cells) if (st.cand[i] & mask) { st.cand[i] &= ~mask; touched.push(i); }
  return touched;
}

// All cells of a region that can still hold v touch cell X (outside the region): X is not v.
function sharedNeighbor(st) {
  const { geo, cand } = st;
  const { regions, regionOf, touchers } = geo;
  for (let reg = 0; reg < regions.length; reg++) {
    const cells = regions[reg];
    for (const v of DIGITS[geo.full[reg]]) {
      const b = bit(v);
      let where = 0; // bit k: cells[k] can hold v
      for (let k = 0; k < cells.length; k++) if (cand[cells[k]] & b) where |= 1 << k;
      if (POP[where] < 2) continue;
      const touched = [];
      for (const { j, mask } of touchers[reg]) {
        if ((cand[j] & b) && !(where & ~mask)) { cand[j] &= ~b; touched.push(j); }
      }
      if (touched.length) {
        return { technique: 'shared-neighbor', cells: touched,
          say: (hint) => {
            if (touched.includes(hint)) return `De ${v} van het vlak ernaast raakt dit vakje altijd, dus valt de ${v} hier af.`;
            const k = touched.filter((j) => regionOf[j] === regionOf[hint]).length;
            if (k) return `De ${v} van het vlak ernaast raakt altijd ${COUNT_WORDS[k]} elders in dit vlak, dus kan de ${v} daar niet.`;
            return `De ${v} van ${regionPhrase(geo, reg, hint)} raakt altijd vakjes in een ander vlak, dus kan de ${v} daar niet.`;
          } };
      }
    }
  }
  return null;
}

function nakedPair(st) {
  const { geo } = st;
  for (let reg = 0; reg < geo.regions.length; reg++) {
    const open = geo.regions[reg].filter((i) => !st.vals[i]);
    for (let a = 0; a < open.length; a++) {
      const m = st.cand[open[a]];
      if (POP[m] !== 2) continue;
      for (let c = a + 1; c < open.length; c++) {
        if (st.cand[open[c]] !== m) continue;
        const touched = eliminate(st, open.filter((i) => i !== open[a] && i !== open[c]), m);
        if (touched.length) {
          const [x, y] = DIGITS[m];
          return { technique: 'naked-pair', cells: touched,
            say: (hint) => {
              if (touched.includes(hint)) return `Twee vakjes in dit vlak delen ${x} en ${y}, dus vallen die hier af.`;
              if (geo.regionOf[hint] === reg) return `Twee vakjes in dit vlak delen ${x} en ${y}, dus vallen die in de andere vakjes van dit vlak af.`;
              return `Twee vakjes in ${regionPhrase(geo, reg, hint)} delen ${x} en ${y}, dus vallen die daar in de andere vakjes af.`;
            } };
        }
      }
    }
  }
  return null;
}

function hiddenPair(st) {
  const { geo, cand } = st;
  for (let reg = 0; reg < geo.regions.length; reg++) {
    const cells = geo.regions[reg];
    if (cells.length < 4) continue; // in a smaller region a naked single always comes first
    // where[v]: bit k set when cells[k] can hold v.
    const where = new Uint8Array(MAX_REGION + 1);
    cells.forEach((i, k) => { for (const v of DIGITS[cand[i]]) where[v] |= 1 << k; });
    for (let x = 1; x < MAX_REGION; x++) {
      if (POP[where[x]] !== 2) continue;
      for (let y = x + 1; y <= MAX_REGION; y++) {
        if (where[y] !== where[x]) continue;
        const pair = cells.filter((_, k) => where[x] & (1 << k));
        const touched = eliminate(st, pair, 0x1f & ~(bit(x) | bit(y)));
        if (touched.length) {
          // The pair cells keep two candidates, so the hint cell is never one of them.
          return { technique: 'hidden-pair', cells: touched,
            say: (hint) => `In ${regionPhrase(geo, reg, hint)} kunnen de ${x} en de ${y} alleen in twee vakjes, dus vallen daar de andere cijfers af.` };
        }
      }
    }
  }
  return null;
}

const ELIMINATIONS = [
  [2, sharedNeighbor],
  [2, nakedPair],
  [3, hiddenPair],
];

function findElimination(st, maxLevel) {
  for (const [level, fn] of ELIMINATIONS) {
    if (level > maxLevel) break;
    const e = fn(st);
    if (e) return e;
  }
  return null;
}

// ---------- solver ----------

function solveState(st, maxLevel) {
  let hardest = 0;
  const techniques = new Set();
  for (;;) {
    const s = findSingle(st);
    if (s) {
      place(st, s.i, s.v);
      techniques.add(s.technique);
      hardest = Math.max(hardest, 1);
      continue;
    }
    const e = findElimination(st, maxLevel);
    if (!e) break;
    techniques.add(e.technique);
    hardest = Math.max(hardest, LEVEL[e.technique]);
  }
  return { solved: st.vals.every((v) => v > 0), hardest, techniques: [...techniques] };
}

function solveLogically(puzzle, maxLevel) {
  const geo = geometry(puzzle);
  const st = stateFromBoard(geo, puzzle.givens);
  const res = solveState(st, maxLevel);
  return { solved: res.solved, hardest: res.hardest, techniques: res.techniques, board: boardFromFlat(geo, st.vals) };
}

// When a single needs several eliminations, the reason explains the hardest one (the last of
// equal level): that is the insight the step is about; easier links the player can find.
function nextStep(puzzle, board) {
  const geo = geometry(puzzle);
  const st = stateFromBoard(geo, board);
  if (st.vals.every((v) => v > 0)) return null;
  let last = null;
  let key = null;
  for (;;) {
    const s = findSingle(st, last && last.cells);
    if (s) {
      return {
        cell: [Math.floor(s.i / geo.cols), s.i % geo.cols],
        value: s.v,
        technique: key ? key.technique : s.technique,
        reason: key ? `${key.say(s.i)} ${singleText(s)}` : singleText(s),
      };
    }
    const e = findElimination(st, puzzle.level);
    if (!e) return null;
    if (!key || LEVEL[e.technique] >= LEVEL[key.technique]) key = e;
    last = e;
  }
}

// ---------- backtracking (tests and generator) ----------

// Depth-first search over the open cells, most constrained first. onSolution(vals) returns true
// to stop. order(values) may shuffle the values tried; the search gives up after nodeLimit nodes.
function search(geo, vals, onSolution, order = (vs) => vs, nodeLimit = Infinity) {
  let nodes = 0;
  const go = () => {
    if (++nodes > nodeLimit) return true;
    let best = -1, bestMask = 0, bestPop = 6;
    for (let i = 0; i < geo.N; i++) {
      if (vals[i]) continue;
      let m = geo.full[geo.regionOf[i]];
      for (const p of geo.peers[i]) if (vals[p]) m &= ~bit(vals[p]);
      if (POP[m] < bestPop) { best = i; bestMask = m; bestPop = POP[m]; if (bestPop <= 1) break; }
    }
    if (best < 0) return onSolution(vals);
    for (const v of order(DIGITS[bestMask].slice())) {
      vals[best] = v;
      const stop = go();
      vals[best] = 0;
      if (stop) return true;
    }
    return false;
  };
  go();
}

function givensValid(geo, vals) {
  for (let i = 0; i < geo.N; i++) {
    const v = vals[i];
    if (!v) continue;
    if (!(geo.full[geo.regionOf[i]] & bit(v))) return false;
    for (const p of geo.peers[i]) if (vals[p] === v) return false;
  }
  return true;
}

export function countSolutions(puzzle, limit = 2) {
  const geo = geometry(puzzle);
  const vals = new Int8Array(geo.N);
  for (let i = 0; i < geo.N; i++) {
    const v = puzzle.givens[Math.floor(i / geo.cols)][i % geo.cols];
    if (v !== null && v !== undefined) {
      if (!Number.isInteger(v) || v < 1 || v > MAX_REGION) return 0;
      vals[i] = v;
    }
  }
  if (!givensValid(geo, vals)) return 0;
  let count = 0;
  search(geo, vals, () => ++count >= limit);
  return count;
}

// ---------- generator ----------

// Relative chance that a new region aims for 1, 2, 3, 4 or 5 cells. Small regions make many
// layouts unfillable (every 2×2 square needs four different values), so big ones dominate.
const TARGET_WEIGHTS = [0, 0, 1, 2, 4];

function pickTarget(rng) {
  let x = rng() * TARGET_WEIGHTS.reduce((a, b) => a + b);
  for (let s = 0; s < MAX_REGION; s++) { x -= TARGET_WEIGHTS[s]; if (x < 0) return s + 1; }
  return MAX_REGION;
}

// Grow regions from seed cells. The next seed, and each cell a region grows into, is a free cell
// with the fewest free orthogonal neighbours (ties at random), so few cells get stranded.
// A stranded single cell joins a touching region that still has room, if there is one.
// Returns region ids per cell, or null when more than MAX_SINGLETONS regions have one cell.
function randomRegions(n, rng) {
  const N = n * n;
  const id = new Int16Array(N).fill(-1);
  const orth = Array.from({ length: N }, (_, i) => neighbors4(Math.floor(i / n), i % n, n, n).map(([r, c]) => r * n + c));
  const freeCount = (i) => orth[i].filter((j) => id[j] < 0).length;
  const mostStranded = (cells) => {
    let best = Infinity, picks = [];
    for (const i of cells) {
      const f = freeCount(i);
      if (f < best) { best = f; picks = [i]; } else if (f === best) picks.push(i);
    }
    return picks[randInt(rng, picks.length)];
  };
  const sizes = [];
  let singletons = 0;
  for (;;) {
    const free = [];
    for (let i = 0; i < N; i++) if (id[i] < 0) free.push(i);
    if (!free.length) break;
    const start = mostStranded(free);
    const reg = sizes.length;
    const target = pickTarget(rng);
    const members = [start];
    id[start] = reg;
    while (members.length < target) {
      const frontier = [];
      for (const i of members) for (const j of orth[i]) if (id[j] < 0 && !frontier.includes(j)) frontier.push(j);
      if (!frontier.length) break;
      const j = mostStranded(frontier);
      id[j] = reg;
      members.push(j);
    }
    if (members.length === 1) {
      const hosts = [...new Set(orth[start].map((j) => id[j]))].filter((h) => h >= 0 && h !== reg && sizes[h] < MAX_REGION);
      if (hosts.length) {
        const h = hosts[randInt(rng, hosts.length)];
        id[start] = h;
        sizes[h]++;
        continue;
      }
      if (++singletons > MAX_SINGLETONS) return null;
    }
    sizes.push(members.length);
  }
  return Array.from({ length: n }, (_, r) => Array.from(id.subarray(r * n, r * n + n)));
}

const MAX_LAYOUTS = 500; // layouts tried for one full grid (most are cheap dead ends)
const FILL_NODE_LIMIT = 300; // search nodes before a layout counts as a dead end

// A random layout with a random full solution; a layout that cannot be filled quickly is replaced.
function randomGrid(n, rng) {
  for (let k = 0; k < MAX_LAYOUTS; k++) {
    const regions = randomRegions(n, rng);
    if (!regions) continue;
    const geo = buildGeometry(n, n, regions);
    let solution = null;
    search(geo, new Int8Array(geo.N), (vals) => { solution = Int8Array.from(vals); return true; },
      (vs) => shuffle(rng, vs), FILL_NODE_LIMIT);
    if (solution) return { regions, geo, solution };
  }
  return null;
}

const MAX_ATTEMPTS = 60; // fresh layouts with a full solution
const DIGS_PER_GRID = 30; // random removal orders tried per grid (digging is cheap, level 3 needs many)

const solvableAt = (geo, flat, level) => solveState(stateFromFlat(geo, flat), level);

// Mask of values cell i can take, looking only at the givens.
function givenMask(geo, givens, i) {
  let m = geo.full[geo.regionOf[i]];
  for (const p of geo.peers[i]) if (givens[p]) m &= ~bit(givens[p]);
  return m;
}

// True when the empty cell i follows from the other givens by one single, so removing it keeps
// the puzzle exactly as solvable as before (no solve needed).
function singleFromGivens(geo, givens, i, v) {
  if (POP[givenMask(geo, givens, i)] === 1) return true;
  return geo.regions[geo.regionOf[i]].every((j) => j === i || givens[j] || !(givenMask(geo, givens, j) & bit(v)));
}

// Remove givens in random order while the puzzle stays solvable with techniques up to `level`.
function dig(geo, solution, level, rng) {
  const givens = Int8Array.from(solution);
  for (const i of shuffle(rng, Array.from({ length: geo.N }, (_, k) => k))) {
    const a = givens[i];
    givens[i] = 0;
    if (!singleFromGivens(geo, givens, i, a) && !solvableAt(geo, givens, level).solved) givens[i] = a;
  }
  return givens;
}

function generate(level, rng) {
  const n = SIZES[level - 1];
  let best = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const grid = randomGrid(n, rng);
    if (!grid) continue;
    const { regions, geo, solution } = grid;
    for (let d = 0; d < DIGS_PER_GRID; d++) {
      const givens = dig(geo, solution, level, rng);
      const { hardest } = solvableAt(geo, givens, level);
      const puzzle = { game: 'suguru', level, rows: n, cols: n, regions,
        givens: boardFromFlat(geo, givens), solution: boardFromFlat(geo, solution) };
      if (level === 1 ? hardest <= 1 : hardest === level) return puzzle;
      if (!best || hardest > best.hardest) best = { hardest, puzzle };
    }
  }
  return best.puzzle;
}

// ---------- groups ----------

function groups(puzzle) {
  const geo = geometry(puzzle);
  return geo.regions.map((cells) => ({ kind: 'regio', cells: cells.map((i) => [Math.floor(i / geo.cols), i % geo.cols]) }));
}

// Full, values exactly 1..n, and no equal touching cells within or around the region.
// Empty cells around the region do not count.
function groupValid(puzzle, board, group) {
  const n = group.cells.length;
  const seen = new Set();
  for (const [r, c] of group.cells) {
    const v = board[r][c];
    if (!Number.isInteger(v) || v < 1 || v > n || seen.has(v)) return false;
    seen.add(v);
    for (const [nr, nc] of neighbors8(r, c, puzzle.rows, puzzle.cols)) if (board[nr][nc] === v) return false;
  }
  return true;
}

export const engine = {
  id: 'suguru',
  name: 'Suguru',
  levels: ['Makkelijk', 'Gemiddeld', 'Moeilijk'],
  values: () => [1, 2, 3, 4, 5],
  pencil: true,
  generate,
  nextStep,
  solveLogically,
  groups,
  groupValid,
};
