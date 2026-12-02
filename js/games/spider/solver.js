// Spider solver: greedy best-first search with a transposition table. It sees the
// face-down cards and the order of the stock.
import { deal } from './cards.js';

const N = 10;
const HINT_NODE_LIMIT = 20000;

// --- Compact internal position --------------------------------------------------------
// cols[c]: card codes (suit * 16 + rank); down[c]: number of face-down cards at the bottom.

function toInternal(state) {
  const cols = state.columns.map((column) => column.map((k) => k.suit * 16 + k.rank));
  const down = state.columns.map((column) => {
    let last = -1;
    column.forEach((k, i) => { if (!k.up) last = i; });
    return last + 1;
  });
  return { cols, down, stock: state.stock.map((k) => k.suit * 16 + k.rank), stockPos: 0 };
}

const rankOf = (code) => code & 15;
const suitOf = (code) => code >> 4;

// Start of the movable run at the top of column c (cols[c].length when there is none).
function runStartOf(p, c) {
  const col = p.cols[c];
  let i = col.length - 1;
  if (i < p.down[c]) return col.length;
  while (i > p.down[c] && col[i - 1] === col[i] + 1) i--;
  return i;
}

// Solver position key; the order of the columns does not matter to the solver, so it is
// sorted away (two positions that differ only in column order count as one). This is
// not the exact `positionKey` used for game history.
// Each column part is prefixed with its face-down count and length (outside the code range).
function key(p) {
  const parts = new Array(N);
  for (let c = 0; c < N; c++) parts[c] = String.fromCharCode(256 + p.down[c], 512 + p.cols[c].length, ...p.cols[c]);
  parts.sort();
  return p.stockPos + '|' + parts.join('');
}

function isWonInternal(p) {
  if (p.stockPos < p.stock.length) return false;
  for (let c = 0; c < N; c++) if (p.cols[c].length) return false;
  return true;
}

// Removes a complete K..A run at the top of column c (and flips the new top card).
// Returns 0 when nothing happened, 1 when a run was removed, 2 when also a card was flipped.
function clearRun(p, c) {
  const col = p.cols[c];
  const n = col.length;
  if (n - 13 < p.down[c] || rankOf(col[n - 1]) !== 1) return 0;
  for (let k = 1; k < 13; k++) if (col[n - 1 - k] !== col[n - 1] + k) return 0;
  col.length = n - 13;
  if (col.length && p.down[c] === col.length) {
    p.down[c]--;
    return 2;
  }
  return 1;
}

function undoClearRun(p, c, result, suit) {
  if (result === 2) p.down[c]++;
  const col = p.cols[c];
  for (let r = 13; r >= 1; r--) col.push(suit * 16 + r);
}

// Applies a move in place and returns the information needed to undo it.
function doMove(p, m) {
  if (m.type === 'deal') {
    const count = Math.min(N, p.stock.length - p.stockPos);
    for (let c = 0; c < count; c++) p.cols[c].push(p.stock[p.stockPos + c]);
    p.stockPos += count;
    const cleared = [];
    for (let c = 0; c < N; c++) {
      const top = p.cols[c][p.cols[c].length - 1];
      const r = clearRun(p, c);
      if (r) cleared.push([c, r, suitOf(top)]);
    }
    return { count, cleared };
  }
  const { from, index, to } = m;
  const moved = p.cols[from].splice(index);
  const suit = suitOf(moved[0]);
  for (const code of moved) p.cols[to].push(code);
  let flipped = false;
  if (index > 0 && p.down[from] === index) {
    p.down[from]--;
    flipped = true;
  }
  const cleared = clearRun(p, to);
  return { count: moved.length, flipped, cleared, suit };
}

function undoMove(p, m, u) {
  if (m.type === 'deal') {
    for (let i = u.cleared.length - 1; i >= 0; i--) undoClearRun(p, u.cleared[i][0], u.cleared[i][1], u.cleared[i][2]);
    p.stockPos -= u.count;
    for (let c = 0; c < u.count; c++) p.cols[c].pop();
    return;
  }
  const { from, to } = m;
  if (u.cleared) undoClearRun(p, to, u.cleared, u.suit);
  if (u.flipped) p.down[from]++;
  const dst = p.cols[to];
  for (const code of dst.splice(dst.length - u.count)) p.cols[from].push(code);
}

// --- Move generation -------------------------------------------------------------------

// Candidate moves, best first by a quick move score (used for hints and tie order). Leaves out moves that cannot help:
// a whole column into an empty column, moves to more than one (equivalent) empty column,
// and splitting a one-suit run unless the part joins a longer one-suit run elsewhere.
// `lateral` marks moves that only shift a run from one fitting card to another, which
// can be undone right away.
function candidateMoves(p) {
  const moves = [];
  let firstEmpty = -1;
  for (let c = 0; c < N; c++) if (p.cols[c].length === 0) { firstEmpty = c; break; }

  for (let from = 0; from < N; from++) {
    const col = p.cols[from];
    if (!col.length) continue;
    const start = runStartOf(p, from);
    const runLength = col.length - start;
    const exposesDown = start === p.down[from] && start > 0;
    const parent = start > p.down[from] ? col[start - 1] : -1;
    const parentFits = parent >= 0 && rankOf(parent) === rankOf(col[start]) + 1;
    for (let index = start; index < col.length; index++) {
      const code = col[index];
      const partial = index > start;
      for (let to = 0; to < N; to++) {
        if (to === from) continue;
        const dst = p.cols[to];
        if (!dst.length) {
          if (to !== firstEmpty || index === 0 || partial) continue;
          const score = exposesDown ? 900 - 20 * p.down[from] : parentFits ? -400 : -200;
          moves.push({ type: 'move', from, index, to, score, lateral: parentFits });
          continue;
        }
        const top = dst[dst.length - 1];
        if (dst.length <= p.down[to] || rankOf(top) !== rankOf(code) + 1) continue;
        const sameSuit = suitOf(top) === suitOf(code);
        let joined = 0;
        if (sameSuit) {
          let j = dst.length - 1;
          while (j > p.down[to] && dst[j - 1] === dst[j] + 1) j--;
          joined = dst.length - j + col.length - index;
        }
        if (partial && joined <= runLength) continue;
        let score = 0;
        if (sameSuit) {
          score += 300 + joined * 10;
          if (joined === 13) score += 5000;
        }
        if (partial) score -= 250;
        else if (exposesDown) score += 1000 - 20 * p.down[from];
        else if (start === 0) score += 600;
        else if (parentFits) score -= sameSuit ? 150 : 500;
        else score += 100;
        moves.push({ type: 'move', from, index, to, score, lateral: parentFits && !sameSuit });
      }
    }
  }
  moves.sort((a, b) => b.score - a.score);
  if (firstEmpty < 0 && p.stockPos < p.stock.length) moves.push({ type: 'deal', score: -10000 });
  return moves;
}

// --- Search ------------------------------------------------------------------------------
// Greedy best-first search: always expand the most promising position found so far
// (ties: the newest), so a bad early choice does not trap the search in a deep subtree.
// Every position is stored once (transposition table); `nodeLimit` caps their number.

// Evaluation weights (tuned on random deals): per face-down card, per off-suit step and
// per gap between face-up cards, per empty column, per column without face-down cards,
// per removed K..A run and per deal from the stock.
const W = { down: 12, offSuit: 4, gap: 6, empty: 12, open: 12, run: 120, deal: 25 };

function evaluate(p, total) {
  let h = 0;
  let onTable = 0;
  for (let c = 0; c < N; c++) {
    const col = p.cols[c];
    const down = p.down[c];
    onTable += col.length;
    if (!col.length) { h += W.empty; continue; }
    h -= W.down * down;
    if (!down) h += W.open;
    for (let i = down; i < col.length - 1; i++) {
      if (col[i + 1] === col[i] - 1) continue;
      h -= rankOf(col[i + 1]) === rankOf(col[i]) - 1 ? W.offSuit : W.gap;
    }
  }
  const inStock = p.stock.length - p.stockPos;
  h += W.run * ((total - onTable - inStock) / 13);
  h += W.deal * (p.stockPos / N);
  return h;
}

function encode(p) {
  let size = 1;
  for (let c = 0; c < N; c++) size += 2 + p.cols[c].length;
  const buf = new Uint8Array(size);
  let i = 0;
  buf[i++] = p.stockPos;
  for (let c = 0; c < N; c++) {
    buf[i++] = p.cols[c].length;
    buf[i++] = p.down[c];
    for (const code of p.cols[c]) buf[i++] = code;
  }
  return buf;
}

function decode(buf, stock) {
  let i = 0;
  const stockPos = buf[i++];
  const cols = new Array(N);
  const down = new Array(N);
  for (let c = 0; c < N; c++) {
    const n = buf[i++];
    down[c] = buf[i++];
    cols[c] = Array.from(buf.subarray(i, i + n));
    i += n;
  }
  return { cols, down, stock, stockPos };
}

// Binary max-heap of node ids ordered by (score, id).
class Heap {
  constructor(score) { this.score = score; this.items = []; }
  better(a, b) { return this.score[a] > this.score[b] || (this.score[a] === this.score[b] && a > b); }
  push(x) {
    const it = this.items;
    it.push(x);
    let i = it.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.better(it[i], it[parent])) break;
      [it[i], it[parent]] = [it[parent], it[i]];
      i = parent;
    }
  }
  pop() {
    const it = this.items;
    const top = it[0];
    const last = it.pop();
    if (it.length) {
      it[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let best = i;
        if (l < it.length && this.better(it[l], it[best])) best = l;
        if (r < it.length && this.better(it[r], it[best])) best = r;
        if (best === i) break;
        [it[i], it[best]] = [it[best], it[i]];
        i = best;
      }
    }
    return top;
  }
  get size() { return this.items.length; }
}

// `excluded`: solver keys of positions the search must never enter.
function search(root, nodeLimit, excluded = null) {
  let total = root.stock.length - root.stockPos;
  for (let c = 0; c < N; c++) total += root.cols[c].length;
  const parent = [-1];
  const move = [null];
  const score = [evaluate(root, total)];
  const bufs = [encode(root)];
  const seen = new Set(excluded);
  seen.add(key(root));
  const heap = new Heap(score);
  heap.push(0);

  const pathTo = (n) => {
    const path = [];
    for (; n > 0; n = parent[n]) path.push(move[n]);
    return path.reverse();
  };

  if (isWonInternal(root)) return { solved: true, path: [], nodes: 1 };
  while (heap.size) {
    const n = heap.pop();
    const p = decode(bufs[n], root.stock);
    bufs[n] = null;
    for (const m of candidateMoves(p)) {
      const u = doMove(p, m);
      const k = key(p);
      if (!seen.has(k)) {
        seen.add(k);
        const id = parent.length;
        parent.push(n);
        move.push(m);
        if (isWonInternal(p)) return { solved: true, path: pathTo(id), nodes: seen.size };
        score.push(evaluate(p, total));
        bufs.push(encode(p));
        heap.push(id);
        if (seen.size >= nodeLimit) return { solved: false, path: null, nodes: seen.size };
      }
      undoMove(p, m, u);
    }
  }
  return { solved: false, path: null, nodes: seen.size };
}

const publicMove = (m) => (m.type === 'deal' ? { type: 'deal' } : { type: 'move', from: m.from, index: m.index, to: m.to });

export function solve(state, { nodeLimit = 200000 } = {}) {
  const { solved, path } = search(toInternal(state), nodeLimit);
  return solved ? path.map(publicMove) : null;
}

export function newWinnableDeal(suits, rng, { nodeLimit = 200000, maxTries = 30 } = {}) {
  for (let t = 0; t < maxTries; t++) {
    const state = deal(suits, rng);
    if (search(toInternal(state), nodeLimit).solved) return state;
  }
  throw new Error(`Geen winbaar spel gevonden na ${maxTries} pogingen.`);
}

// Exact position key for a public state: stock size, then every column in order with
// each card's suit, rank and face-up state (one character per card, '/' between columns).
// Unlike the solver's own key, column order is kept.
export function positionKey(state) {
  return state.stock.length + '|' + state.columns
    .map((column) => String.fromCharCode(...column.map((k) => 48 + k.suit * 16 + k.rank + (k.up ? 64 : 0))))
    .join('/');
}

// Solver key of a position given by `positionKey`, as reached from the internal
// position `p` (same stock), or null when it cannot be reached from `p` (other stock size).
function solverKeyOf(positionKeyString, p) {
  const bar = positionKeyString.indexOf('|'); // card characters may include '|' too
  const stockSize = positionKeyString.slice(0, bar);
  const columns = positionKeyString.slice(bar + 1);
  if (Number(stockSize) !== p.stock.length - p.stockPos) return null;
  const parts = columns.split('/');
  const q = { cols: [], down: [], stock: p.stock, stockPos: p.stockPos };
  for (let c = 0; c < N; c++) {
    const codes = [...(parts[c] || '')].map((ch) => ch.charCodeAt(0) - 48);
    let last = -1;
    codes.forEach((code, i) => { if (code < 64) last = i; });
    q.cols.push(codes.map((code) => code & 63));
    q.down.push(last + 1);
  }
  return key(q);
}

// First move of a short solver search; otherwise the best heuristic move that cannot
// simply be undone (dealing comes before moves that only rearrange); null when there is
// nothing useful left to do. `seen`: positionKeys of earlier positions in this game; a
// hint never leads back to one of them (nor to the current position), and the search
// does not plan through them.
export function hint(state, { seen = [] } = {}) {
  const p = toInternal(state);
  const excluded = new Set();
  for (const k of seen) {
    const solverKey = solverKeyOf(k, p);
    if (solverKey !== null) excluded.add(solverKey);
  }
  excluded.add(key(p));
  const { solved, path } = search(p, HINT_NODE_LIMIT, excluded);
  if (solved && path.length) return publicMove(path[0]);
  const leadsBack = (m) => {
    const u = doMove(p, m);
    const k = key(p);
    undoMove(p, m, u);
    return excluded.has(k);
  };
  const moves = candidateMoves(p).filter((m) => (m.type === 'deal' || !m.lateral) && !leadsBack(m));
  const best = moves.find((m) => m.type === 'deal' || m.score > 0) || moves[0];
  return best ? publicMove(best) : null;
}
