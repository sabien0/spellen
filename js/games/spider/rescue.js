// Rescue: the latest position of a game from which the solver still finds a win.
import { solve } from './solver.js';

const NODE_LIMIT = 50000;
const START_NODE_LIMIT = 200000; // the first position gets a longer search: it is the last resort

// `positions`: the game so far, oldest first, the current position last.
// Returns { index, path } (path: the winning moves from positions[index]) or null.
// A position that can be won means every earlier one can be won too, so this steps back
// in growing strides until a win is found and then narrows down by halving. The solver can
// miss a win, so the result may lie a little earlier than strictly needed, never too late.
export function findRescue(positions, solver = solve) {
  const last = positions.length - 1;
  if (last < 0) return null;
  const attempt = (i) => solver(positions[i], { nodeLimit: i === 0 ? START_NODE_LIMIT : NODE_LIMIT });
  let lost = last + 1; // earliest position without a win found
  let index = last;
  let path = null;
  for (let stride = 1; ; stride *= 2) {
    path = attempt(index);
    if (path) break;
    if (index === 0) return null;
    lost = index;
    index = Math.max(0, index - stride);
  }
  while (lost - index > 1) {
    const mid = (index + lost) >> 1;
    const found = attempt(mid);
    if (found) { index = mid; path = found; } else lost = mid;
  }
  return { index, path };
}
