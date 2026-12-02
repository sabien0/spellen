import { shuffle } from '../core/rng.js';

// Cells are indexed 0..80 (i = r * 9 + c). Candidates are 9-bit masks (bit v-1 = digit v).
const ALL = 0x1ff;
const bit = (v) => 1 << (v - 1);

const POP = new Uint8Array(512);
for (let m = 1; m < 512; m++) POP[m] = POP[m >> 1] + (m & 1);
const DIGITS = Array.from({ length: 512 }, (_, m) => {
  const out = [];
  for (let v = 1; v <= 9; v++) if (m & bit(v)) out.push(v);
  return out;
});

const boxOf = (i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3);

// UNITS: 0..8 rows, 9..17 columns, 18..26 blocks.
const UNITS = [];
for (let r = 0; r < 9; r++) UNITS.push({ kind: 'rij', n: r, cells: Array.from({ length: 9 }, (_, c) => r * 9 + c) });
for (let c = 0; c < 9; c++) UNITS.push({ kind: 'kolom', n: c, cells: Array.from({ length: 9 }, (_, r) => r * 9 + c) });
for (let b = 0; b < 9; b++) {
  const r0 = Math.floor(b / 3) * 3, c0 = (b % 3) * 3;
  UNITS.push({ kind: 'blok', n: b, cells: Array.from({ length: 9 }, (_, k) => (r0 + Math.floor(k / 3)) * 9 + c0 + (k % 3)) });
}
const CELL_UNITS = Array.from({ length: 81 }, (_, i) => [Math.floor(i / 9), 9 + (i % 9), 18 + boxOf(i)]);
const PEERS = Array.from({ length: 81 }, (_, i) => {
  const s = new Set();
  for (const u of CELL_UNITS[i]) for (const j of UNITS[u].cells) if (j !== i) s.add(j);
  return [...s];
});
// Hidden singles are searched blocks first: easiest for a player to see.
const SINGLE_UNIT_ORDER = Array.from({ length: 27 }, (_, k) => (k + 18) % 27);

const LEVEL = {
  'naked-single': 1, 'hidden-single': 1,
  pointing: 2, claiming: 2, 'naked-pair': 2,
  'hidden-pair': 3, 'naked-triple': 3, 'x-wing': 3,
};

// ---------- state ----------

function stateFromBoard(board) {
  const vals = new Int8Array(81);
  const cand = new Uint16Array(81);
  for (let i = 0; i < 81; i++) {
    const v = board[Math.floor(i / 9)][i % 9];
    if (Number.isInteger(v) && v >= 1 && v <= 9) vals[i] = v;
  }
  for (let i = 0; i < 81; i++) {
    if (vals[i]) continue;
    let m = ALL;
    for (const p of PEERS[i]) if (vals[p]) m &= ~bit(vals[p]);
    cand[i] = m;
  }
  return { vals, cand };
}

function place(st, i, v) {
  st.vals[i] = v;
  st.cand[i] = 0;
  const b = ~bit(v);
  for (const p of PEERS[i]) st.cand[p] &= b;
}

function toBoard(st) {
  return Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => st.vals[r * 9 + c] || null));
}

// ---------- singles ----------

function nakedSingleAt(st, i) {
  return !st.vals[i] && POP[st.cand[i]] === 1 ? { i, v: DIGITS[st.cand[i]][0], technique: 'naked-single' } : null;
}

function hiddenSingleIn(st, u) {
  const { cells } = UNITS[u];
  for (let v = 1; v <= 9; v++) {
    const b = bit(v);
    let at = -1, n = 0;
    for (const i of cells) if (st.cand[i] & b) { at = i; if (++n > 1) break; }
    if (n === 1) return { i: at, v, technique: 'hidden-single', unit: u };
  }
  return null;
}

// prefer: optional list of cells touched by the last elimination; singles there come first.
function findSingle(st, prefer) {
  if (prefer) {
    for (const i of prefer) { const s = nakedSingleAt(st, i); if (s) return s; }
    const units = new Set();
    for (const i of prefer) for (const u of CELL_UNITS[i]) units.add(u);
    for (const u of SINGLE_UNIT_ORDER) {
      if (units.has(u)) { const s = hiddenSingleIn(st, u); if (s) return s; }
    }
  }
  for (let i = 0; i < 81; i++) { const s = nakedSingleAt(st, i); if (s) return s; }
  for (const u of SINGLE_UNIT_ORDER) { const s = hiddenSingleIn(st, u); if (s) return s; }
  return null;
}

// "dit blok" (het-woord), "deze rij" / "deze kolom" (de-woorden).
const groupPhrase = (kind) => (kind === 'blok' ? 'dit blok' : `deze ${kind}`);

function singleText(s) {
  if (s.technique === 'naked-single') return `Dit vakje kan alleen nog een ${s.v} zijn.`;
  return `In ${groupPhrase(UNITS[s.unit].kind)} kan de ${s.v} alleen nog hier.`;
}

// ---------- eliminations ----------
// Each finder returns { technique, cells, say } after removing candidates, or null if nothing changed.
// say(here) gives the Dutch sentence: here = the hint cell is one of the eliminated cells;
// otherwise the sentence names where the candidates were removed.

const groupName = (u) => `${UNITS[u].kind} ${UNITS[u].n + 1}`;
const listDigits = (ds) => (ds.length === 2 ? `${ds[0]} en ${ds[1]}` : `${ds.slice(0, -1).join(', ')} en ${ds[ds.length - 1]}`);

function eliminate(st, cells, mask) {
  const touched = [];
  for (const i of cells) if (st.cand[i] & mask) { st.cand[i] &= ~mask; touched.push(i); }
  return touched;
}

function cellsWith(st, u, b) {
  return UNITS[u].cells.filter((i) => st.cand[i] & b);
}

function pointing(st) {
  for (let box = 0; box < 9; box++) {
    for (let v = 1; v <= 9; v++) {
      const b = bit(v);
      const cs = cellsWith(st, 18 + box, b);
      if (cs.length < 2) continue;
      for (const [line, word] of [[(i) => Math.floor(i / 9), 'rij'], [(i) => 9 + (i % 9), 'kolom']]) {
        const u = line(cs[0]);
        if (!cs.every((i) => line(i) === u)) continue;
        const targets = UNITS[u].cells.filter((i) => boxOf(i) !== box);
        const touched = eliminate(st, targets, b);
        if (touched.length) {
          return { technique: 'pointing', cells: touched,
            say: (here) => `In blok ${box + 1} moet de ${v} in ${word} ${UNITS[u].n + 1} staan, dus ${here
              ? `valt de ${v} hier af` : `kan de ${v} elders in ${word} ${UNITS[u].n + 1} niet meer`}.` };
        }
      }
    }
  }
  return null;
}

function claiming(st) {
  for (let u = 0; u < 18; u++) {
    for (let v = 1; v <= 9; v++) {
      const b = bit(v);
      const cs = cellsWith(st, u, b);
      if (cs.length < 2) continue;
      const box = boxOf(cs[0]);
      if (!cs.every((i) => boxOf(i) === box)) continue;
      const targets = UNITS[18 + box].cells.filter((i) => !UNITS[u].cells.includes(i));
      const touched = eliminate(st, targets, b);
      if (touched.length) {
        return { technique: 'claiming', cells: touched,
          say: (here) => `In blok ${box + 1} moet de ${v} in ${groupName(u)} staan, dus ${here
            ? `valt de ${v} hier af` : `kan de ${v} elders in blok ${box + 1} niet meer`}.` };
      }
    }
  }
  return null;
}

function nakedSubset(st, size, technique) {
  for (let u = 0; u < 27; u++) {
    const open = UNITS[u].cells.filter((i) => !st.vals[i] && POP[st.cand[i]] >= 2 && POP[st.cand[i]] <= size);
    const pick = (start, chosen, mask) => {
      if (chosen.length === size) {
        if (POP[mask] !== size) return null;
        const targets = UNITS[u].cells.filter((i) => !st.vals[i] && !chosen.includes(i));
        const touched = eliminate(st, targets, mask);
        return touched.length ? { mask, touched } : null;
      }
      for (let k = start; k < open.length; k++) {
        const m = mask | st.cand[open[k]];
        if (POP[m] > size) continue;
        const res = pick(k + 1, [...chosen, open[k]], m);
        if (res) return res;
      }
      return null;
    };
    const res = pick(0, [], 0);
    if (res) {
      const ds = listDigits(DIGITS[res.mask]);
      const count = size === 2 ? 'Twee' : 'Drie';
      const say = (here) => (here
        ? `${count} vakjes in ${groupPhrase(UNITS[u].kind)} delen ${ds}, dus vallen die hier af.`
        : `${count} vakjes in ${groupName(u)} delen ${ds}, dus kunnen de ${ds} nergens anders in ${groupName(u)}.`);
      return { technique, cells: res.touched, say };
    }
  }
  return null;
}

function hiddenPair(st) {
  for (let u = 0; u < 27; u++) {
    const pos = [];
    for (let v = 1; v <= 9; v++) pos[v] = cellsWith(st, u, bit(v));
    for (let x = 1; x <= 8; x++) {
      if (pos[x].length !== 2) continue;
      for (let y = x + 1; y <= 9; y++) {
        if (pos[y].length !== 2 || pos[y][0] !== pos[x][0] || pos[y][1] !== pos[x][1]) continue;
        const keep = bit(x) | bit(y);
        const touched = eliminate(st, pos[x], ALL & ~keep);
        if (touched.length) {
          return { technique: 'hidden-pair', cells: touched,
            // The pair cells keep two candidates, so the hint cell is never one of them.
            say: () => `In ${groupName(u)} kunnen de ${x} en de ${y} alleen in twee vakjes, dus vallen daar de andere cijfers af.` };
        }
      }
    }
  }
  return null;
}

function xWing(st) {
  // base 0: rows as base lines, columns as cover; base 9: the transpose.
  for (const [base, cover, baseWord, coverWord] of [[0, 9, 'rij', 'kolom'], [9, 0, 'kolom', 'rij']]) {
    for (let v = 1; v <= 9; v++) {
      const b = bit(v);
      const lines = [];
      for (let k = 0; k < 9; k++) {
        const cs = cellsWith(st, base + k, b);
        if (cs.length === 2) lines.push({ k, at: cs.map((i) => (base === 0 ? i % 9 : Math.floor(i / 9))) });
      }
      for (let a = 0; a < lines.length; a++) {
        for (let c = a + 1; c < lines.length; c++) {
          const A = lines[a], B = lines[c];
          if (A.at[0] !== B.at[0] || A.at[1] !== B.at[1]) continue;
          const targets = [];
          for (const x of A.at) {
            for (const i of UNITS[cover + x].cells) {
              const k = base === 0 ? Math.floor(i / 9) : i % 9;
              if (k !== A.k && k !== B.k) targets.push(i);
            }
          }
          const touched = eliminate(st, targets, b);
          if (touched.length) {
            return { technique: 'x-wing', cells: touched,
              say: (here) => `In ${baseWord} ${A.k + 1} en ${B.k + 1} kan de ${v} alleen in ${coverWord} ${A.at[0] + 1} en ${A.at[1] + 1}, dus ${here
                ? `valt de ${v} hier af` : `kan de ${v} elders in die twee ${coverWord === 'rij' ? 'rijen' : 'kolommen'} niet meer`}.` };
          }
        }
      }
    }
  }
  return null;
}

const ELIMINATIONS = [
  [2, pointing],
  [2, claiming],
  [2, (st) => nakedSubset(st, 2, 'naked-pair')],
  [3, hiddenPair],
  [3, (st) => nakedSubset(st, 3, 'naked-triple')],
  [3, xWing],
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
  const solved = st.vals.every((v) => v > 0);
  return { solved, hardest, techniques: [...techniques] };
}

function solveLogically(puzzle, maxLevel) {
  const st = stateFromBoard(puzzle.givens);
  const res = solveState(st, maxLevel);
  return { solved: res.solved, hardest: res.hardest, techniques: res.techniques, board: toBoard(st) };
}

function nextStep(puzzle, board) {
  const st = stateFromBoard(board);
  if (st.vals.every((v) => v > 0)) return null;
  let last = null;
  let technique = null;
  for (;;) {
    const s = findSingle(st, last && last.cells);
    if (s) {
      if (!technique) technique = s.technique;
      return {
        cell: [Math.floor(s.i / 9), s.i % 9],
        value: s.v,
        technique,
        reason: last ? `${last.say(last.cells.includes(s.i))} ${singleText(s)}` : singleText(s),
      };
    }
    const e = findElimination(st, puzzle.level);
    if (!e) return null;
    if (!technique || LEVEL[e.technique] >= LEVEL[technique]) technique = e.technique;
    last = e;
  }
}

// ---------- backtracking (tests and generator checks) ----------

export function countSolutions(puzzle, limit = 2) {
  const vals = new Int8Array(81);
  const rowM = new Uint16Array(9), colM = new Uint16Array(9), boxM = new Uint16Array(9);
  for (let i = 0; i < 81; i++) {
    const v = puzzle.givens[Math.floor(i / 9)][i % 9];
    if (!v) continue;
    const b = bit(v), r = Math.floor(i / 9), c = i % 9, x = boxOf(i);
    if ((rowM[r] | colM[c] | boxM[x]) & b) return 0;
    vals[i] = v; rowM[r] |= b; colM[c] |= b; boxM[x] |= b;
  }
  let count = 0;
  const search = () => {
    let best = -1, bestMask = 0, bestPop = 10;
    for (let i = 0; i < 81; i++) {
      if (vals[i]) continue;
      const m = ALL & ~(rowM[Math.floor(i / 9)] | colM[i % 9] | boxM[boxOf(i)]);
      if (POP[m] < bestPop) { best = i; bestMask = m; bestPop = POP[m]; if (bestPop <= 1) break; }
    }
    if (best < 0) { count++; return; }
    const r = Math.floor(best / 9), c = best % 9, x = boxOf(best);
    for (const v of DIGITS[bestMask]) {
      const b = bit(v);
      vals[best] = v; rowM[r] |= b; colM[c] |= b; boxM[x] |= b;
      search();
      vals[best] = 0; rowM[r] &= ~b; colM[c] &= ~b; boxM[x] &= ~b;
      if (count >= limit) return;
    }
  };
  search();
  return count;
}

// ---------- generator ----------

function fullGrid(rng) {
  const vals = new Int8Array(81);
  const rowM = new Uint16Array(9), colM = new Uint16Array(9), boxM = new Uint16Array(9);
  const fill = (i) => {
    if (i === 81) return true;
    const r = Math.floor(i / 9), c = i % 9, x = boxOf(i);
    const free = ALL & ~(rowM[r] | colM[c] | boxM[x]);
    for (const v of shuffle(rng, DIGITS[free].slice())) {
      const b = bit(v);
      vals[i] = v; rowM[r] |= b; colM[c] |= b; boxM[x] |= b;
      if (fill(i + 1)) return true;
      vals[i] = 0; rowM[r] &= ~b; colM[c] &= ~b; boxM[x] &= ~b;
    }
    return false;
  };
  fill(0);
  return vals;
}

function boardFromFlat(flat) {
  return Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => flat[r * 9 + c] || null));
}

const MAX_ATTEMPTS = 40; // fresh full grids
const DIGS_PER_GRID = 5; // random removal orders tried per grid

const solvableAt = (flat, level) => solveState(stateFromBoard(boardFromFlat(flat)), level);

// Remove givens while the puzzle stays solvable with techniques up to `level`:
// first in point-symmetric pairs (i, 80 - i), then single cells to dig deeper.
function dig(solution, level, rng) {
  const givens = Int8Array.from(solution);
  for (const i of shuffle(rng, Array.from({ length: 41 }, (_, k) => k))) {
    const j = 80 - i;
    const a = givens[i], b = givens[j];
    givens[i] = 0; givens[j] = 0;
    if (!solvableAt(givens, level).solved) { givens[i] = a; givens[j] = b; }
  }
  for (const i of shuffle(rng, Array.from({ length: 81 }, (_, k) => k))) {
    const a = givens[i];
    if (!a) continue;
    givens[i] = 0;
    if (!solvableAt(givens, level).solved) givens[i] = a;
  }
  return givens;
}

function generate(level, rng) {
  let best = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const solution = fullGrid(rng);
    for (let d = 0; d < DIGS_PER_GRID; d++) {
      const givens = dig(solution, level, rng);
      const { hardest } = solvableAt(givens, level);
      const puzzle = { game: 'sudoku', level, rows: 9, cols: 9, givens: boardFromFlat(givens), solution: boardFromFlat(solution) };
      if (level === 1 ? hardest <= 1 : hardest === level) return puzzle;
      if (!best || hardest > best.hardest) best = { hardest, puzzle };
    }
  }
  return best.puzzle;
}

// ---------- groups ----------

function groups() {
  return UNITS.map((u) => ({ kind: u.kind, cells: u.cells.map((i) => [Math.floor(i / 9), i % 9]) }));
}

function groupValid(puzzle, board, group) {
  const seen = new Set();
  for (const [r, c] of group.cells) {
    const v = board[r][c];
    if (v === null || v === undefined || seen.has(v)) return false;
    seen.add(v);
  }
  return true;
}

export const engine = {
  id: 'sudoku',
  name: 'Sudoku',
  levels: ['Makkelijk', 'Gemiddeld', 'Moeilijk'],
  values: () => [1, 2, 3, 4, 5, 6, 7, 8, 9],
  pencil: true,
  generate,
  nextStep,
  solveLogically,
  groups,
  groupValid,
};
