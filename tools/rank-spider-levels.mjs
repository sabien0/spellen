// Offline tool: picks the fixed Spider deals for 2 and 4 suits, easiest first, and writes
// js/games/spider/level-seeds.js. Run: node tools/rank-spider-levels.mjs (takes minutes).
//
// Difficulty is measured with a simulated player that, like a person, only uses the open
// cards: the share of its games it wins. The solver sees the face-down cards, so it can
// prove that a deal is winnable but says little about how hard the deal is to play.
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { mulberry32 } from '../js/core/rng.js';
import { deal } from '../js/games/spider/cards.js';
import { internals, solve } from '../js/games/spider/solver.js';

const { toInternal, key, doMove, undoMove, candidateMoves, evaluate, isWonInternal } = internals;
const LEVELS = 100;
const SOLVE_LIMIT = 50000; // same as the rescue search, so the start of a level can always be rescued
const PLAN = {
  2: { deals: 6000, rough: 16, fine: 300, keep: 600 },
  4: { deals: 40000, rough: 10, fine: 300, keep: 600 },
};

// One game. Each turn: look a few moves ahead through moves that reveal nothing, take the
// line that ends best, or deal when nothing improves. Ties and judgement are a bit random.
export function playout(state, rng, { look = 60, noise = 6 } = {}) {
  const p = toInternal(state);
  const visited = new Set([key(p)]);
  for (let moves = 0; moves < 600;) {
    if (isWonInternal(p)) break;
    const base = evaluate(p, 104);
    const local = new Set([key(p)]);
    const frontier = [{ path: [], v: base }];
    let best = null;
    let nodes = 0;
    while (frontier.length && nodes < look) {
      frontier.sort((a, b) => b.v - a.v);
      const cur = frontier.shift();
      const undo = cur.path.map((m) => doMove(p, m));
      for (const m of candidateMoves(p)) {
        if (m.type === 'deal') continue;
        const down = p.down[m.from];
        const u = doMove(p, m);
        nodes++;
        const k = key(p);
        if (!local.has(k) && !visited.has(k)) {
          local.add(k);
          const reveals = p.down[m.from] < down || u.cleared;
          const v = evaluate(p, 104) + (reveals ? 10 : 0) + (rng() - 0.5) * noise - cur.path.length;
          const node = { path: [...cur.path, m], v };
          if (!best || v > best.v) best = node;
          if (!reveals && node.path.length < 5) frontier.push(node);
        }
        undoMove(p, m, u);
      }
      for (let i = undo.length - 1; i >= 0; i--) undoMove(p, cur.path[i], undo[i]);
    }
    const mayDeal = p.stockPos < p.stock.length && p.cols.every((c) => c.length);
    if (best && (best.v > base || !mayDeal)) for (const m of best.path) { doMove(p, m); moves++; visited.add(key(p)); }
    else if (mayDeal) { doMove(p, { type: 'deal' }); moves++; visited.add(key(p)); }
    else break;
  }
  const left = p.cols.reduce((n, c) => n + c.length, 0) + p.stock.length - p.stockPos;
  return { won: isWonInternal(p), runs: (104 - left) / 13 };
}

// Win share, with completed runs as a fine tie-break (matters when nearly nothing is won).
export function ease(suits, seed, games, salt = 0, options = {}) {
  const state = deal(suits, mulberry32(seed));
  let won = 0;
  let runs = 0;
  for (let g = 0; g < games; g++) {
    const r = playout(state, mulberry32((seed * 31 + g * 7919 + salt) >>> 0), options);
    if (r.won) won++;
    runs += r.runs;
  }
  return { seed, win: won / games, score: won / games + runs / games / 100 };
}

if (!isMainThread) {
  const { suits, seeds, games, salt, prove } = workerData;
  const out = [];
  for (const seed of seeds) {
    if (prove && !solve(deal(suits, mulberry32(seed)), { nodeLimit: SOLVE_LIMIT })) continue;
    out.push(ease(suits, seed, games, salt));
  }
  parentPort.postMessage(out);
}

async function parallel(suits, seeds, games, salt, prove) {
  const n = Math.max(1, availableParallelism() - 2);
  const parts = Array.from({ length: n }, (_, i) => seeds.filter((_, j) => j % n === i));
  const results = await Promise.all(parts.map((part) => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { suits, seeds: part, games, salt, prove } });
    w.once('message', resolve);
    w.once('error', reject);
  })));
  return results.flat().sort((a, b) => b.score - a.score || a.seed - b.seed);
}

async function rank(suits) {
  const { deals, rough, fine, keep } = PLAN[suits];
  const all = await parallel(suits, Array.from({ length: deals }, (_, i) => i + 1), rough, 1, false);
  const average = all.reduce((n, r) => n + r.win, 0) / all.length;
  // The easiest ones, plus an even sample of the better half for the later levels.
  const half = all.slice(0, Math.floor(all.length / 2));
  const picked = new Set(half.slice(0, keep / 2).map((r) => r.seed));
  for (let i = 0; i < keep / 2; i++) picked.add(half[Math.floor(i * half.length / (keep / 2))].seed);
  // Measured afresh (other random games), so lucky outliers of the rough round drop back.
  const measured = await parallel(suits, [...picked], fine, 2, true);
  // Level n aims at a win share that falls evenly from the easiest deal to the average one.
  const top = measured[4].score;
  const bottom = Math.min(top, average + 0.01);
  const pool = measured.slice();
  const levels = [];
  for (let n = 0; n < LEVELS; n++) {
    const goal = top - (top - bottom) * (n / (LEVELS - 1));
    let best = 0;
    for (let i = 1; i < pool.length; i++) if (Math.abs(pool[i].score - goal) < Math.abs(pool[best].score - goal)) best = i;
    levels.push(pool.splice(best, 1)[0]);
  }
  levels.sort((a, b) => b.score - a.score);
  console.log(`${suits} kleuren: gemiddeld ${(average * 100).toFixed(1)}%; levels 1,10,25,50,75,100:`,
    [0, 9, 24, 49, 74, 99].map((i) => `${(levels[i].win * 100).toFixed(0)}%`).join(' '));
  return levels.map((r) => r.seed);
}

if (isMainThread && process.argv[1] && import.meta.url.endsWith('/rank-spider-levels.mjs') && process.argv[1].endsWith('rank-spider-levels.mjs')) {
  const two = await rank(2);
  const four = await rank(4);
  const list = (seeds) => seeds.join(', ').replace(/(.{1,96})(?:, |$)/g, '  $1,\n');
  writeFileSync(new URL('../js/games/spider/level-seeds.js', import.meta.url), `// Generated by tools/rank-spider-levels.mjs; do not edit by hand.
// Deal seeds per suit count, level 1 first, from easy to hard. Every deal is proven
// winnable. Changing cards.js (deck or dealing order) or rng.js invalidates this list.
export const LEVEL_SEEDS = {
  2: [
${list(two).replace(/^ {2}/gm, '    ')}  ],
  4: [
${list(four).replace(/^ {2}/gm, '    ')}  ],
};
`);
}
