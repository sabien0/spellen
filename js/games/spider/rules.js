// Spider rules. All functions are pure: `apply` returns a new state and never mutates its input.

export const EMPTY_COLUMN_REASON = 'Vul eerst alle lege kolommen.';
export const EMPTY_STOCK_REASON = 'De stapel is leeg.';

// Whether card `above` continues a run on card `below`: both face-up, same suit, one rank lower.
export function continuesRun(below, above) {
  return below.up && above.up && below.suit === above.suit && below.rank === above.rank + 1;
}

// Index of the first card of the longest movable run at the top of the column:
// face-up, one suit, descending by one. Returns column.length for an empty column.
export function runStart(column) {
  let i = column.length - 1;
  if (i < 0 || !column[i].up) return column.length;
  while (i > 0) {
    if (!continuesRun(column[i - 1], column[i])) break;
    i--;
  }
  return i;
}

export function canDeal(state) {
  if (state.stock.length === 0) return { ok: false, reason: EMPTY_STOCK_REASON };
  if (state.columns.some((c) => c.length === 0)) return { ok: false, reason: EMPTY_COLUMN_REASON };
  return { ok: true };
}

export function legalMoves(state) {
  const moves = [];
  const { columns } = state;
  for (let from = 0; from < columns.length; from++) {
    const source = columns[from];
    for (let index = runStart(source); index < source.length; index++) {
      const rank = source[index].rank;
      for (let to = 0; to < columns.length; to++) {
        if (to === from) continue;
        const target = columns[to];
        const top = target[target.length - 1];
        if (!top || (top.up && top.rank === rank + 1)) moves.push({ type: 'move', from, index, to });
      }
    }
  }
  if (canDeal(state).ok) moves.push({ type: 'deal' });
  return moves;
}

function isLegal(state, move) {
  if (move.type === 'deal') return canDeal(state).ok;
  const { from, index, to } = move;
  const source = state.columns[from];
  const target = state.columns[to];
  if (!source || !target || from === to) return false;
  if (!Number.isInteger(index) || index < runStart(source) || index >= source.length) return false;
  const top = target[target.length - 1];
  return !top || (top.up && top.rank === source[index].rank + 1);
}

// Flip the top card of columns[i] face-up (copying the column). Returns whether it flipped.
function flipTop(columns, i) {
  const column = columns[i];
  const top = column[column.length - 1];
  if (!top || top.up) return false;
  columns[i] = [...column.slice(0, -1), { ...top, up: true }];
  return true;
}

function isCompleteRun(column) {
  const n = column.length;
  if (n < 13) return false;
  const suit = column[n - 1].suit;
  for (let k = 0; k < 13; k++) {
    const card = column[n - 1 - k];
    if (!card.up || card.suit !== suit || card.rank !== k + 1) return false;
  }
  return true;
}

export function apply(state, move) {
  if (!isLegal(state, move)) throw new Error(`Illegale zet: ${JSON.stringify(move)}`);
  const columns = state.columns.slice();
  const done = state.done.slice();
  let stock = state.stock;
  const completed = [];
  let flipped = false;

  const clearRuns = (i) => {
    while (isCompleteRun(columns[i])) {
      done.push(columns[i][columns[i].length - 1].suit);
      columns[i] = columns[i].slice(0, -13);
      if (!completed.includes(i)) completed.push(i);
      if (flipTop(columns, i)) flipped = true;
    }
  };

  if (move.type === 'deal') {
    const dealt = stock.slice(0, columns.length);
    stock = stock.slice(columns.length);
    for (let i = 0; i < dealt.length; i++) columns[i] = [...columns[i], { ...dealt[i], up: true }];
    for (let i = 0; i < columns.length; i++) clearRuns(i);
  } else {
    const { from, index, to } = move;
    const moved = columns[from].slice(index);
    columns[from] = columns[from].slice(0, index);
    columns[to] = [...columns[to], ...moved];
    if (flipTop(columns, from)) flipped = true;
    clearRuns(to);
  }
  return { state: { ...state, columns, stock, done }, completed, flipped };
}

export function isWon(state) {
  return state.stock.length === 0 && state.columns.every((c) => c.length === 0);
}
