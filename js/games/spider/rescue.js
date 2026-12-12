// Rescue: the latest position of a game from which the solver still finds a win.
import { apply } from './rules.js';
import { positionKey, solve } from './solver.js';

const NODE_LIMIT = 50000;
const START_NODE_LIMIT = 200000; // the first position gets a longer search: it is the last resort
const BUDGET_MS = 20000;

// `positions`: the game so far, oldest first, the current position last.
// Returns { index, path } (path: the winning moves from positions[index]) or null.
// First steps back in growing strides until a win is found. The solver can miss a win, so
// positions after that one are then tried too, spread out first and ever closer together,
// moving up on every hit. Given enough time that tries them all; `budget` (ms) cuts it short.
export function findRescue(positions, { solver = solve, budget = BUDGET_MS, now = Date.now } = {}) {
  const last = positions.length - 1;
  if (last < 0) return null;
  const tried = new Set();
  let index = last;
  let path = null;
  const attempt = (i) => {
    tried.add(i);
    const found = solver(positions[i], { nodeLimit: i === 0 ? START_NODE_LIMIT : NODE_LIMIT });
    if (found) { index = i; path = found; }
    return !!found;
  };
  for (let i = last, stride = 1; !attempt(i); stride *= 2) {
    if (i === 0) return null;
    i = Math.max(0, i - stride);
  }
  // Counted from here: on a slow phone the first win alone can take longer than the budget.
  const deadline = now() + budget;
  for (let stride = (last - index) >> 1 || 1; index < last; stride >>= 1) {
    for (let i = index + stride; i <= last; i += stride) {
      if (tried.has(i)) continue;
      if (now() >= deadline) return { index, path };
      attempt(i); // a hit moves `index` up to i; the loop goes on from there
    }
    if (stride === 1) break;
  }
  return { index, path };
}

// The winning moves from `state` by position, so Hint can follow them.
// Throws when a move is not legal.
export function planMoves(state, path) {
  const plan = new Map();
  for (const move of path) {
    plan.set(positionKey(state), move);
    state = apply(state, move).state;
  }
  return plan;
}
