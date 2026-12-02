import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLabel, cardHtml, columnTops } from '../js/ui/spider-render.js';
import { bestMove, canDrop, encodeSave, pushHistory, removalDisplay, restoreSaved, HISTORY_CAP } from '../js/ui/spider-view.js';
import { apply } from '../js/games/spider/rules.js';
import { deal, makeDeck } from '../js/games/spider/cards.js';
import { mulberry32 } from '../js/core/rng.js';

let nextId = 5000;
const SUIT = { s: 0, h: 1, r: 2, k: 3 };
function card(token) {
  const up = !token.startsWith('_');
  const t = up ? token : token.slice(1);
  return { rank: Number(t.slice(0, -1)), suit: SUIT[t.slice(-1)], up, id: nextId++ };
}
const col = (text) => (text.trim() ? text.trim().split(/\s+/).map(card) : []);
function state(cols, { stock = [], done = [], suits = 2 } = {}) {
  const columns = [];
  for (let i = 0; i < 10; i++) columns.push(col(cols[i] || ''));
  return { suits, columns, stock: stock.map((t) => card('_' + t)), done: done.slice() };
}
const run = (suit, from = 13, to = 1) => {
  const out = [];
  for (let r = from; r >= to; r--) out.push(`${r}${suit}`);
  return out.join(' ');
};

test('cardLabel: Dutch ranks and suit symbols, hearts and diamonds red', () => {
  assert.deepEqual(cardLabel({ rank: 1, suit: 0 }), { rank: 'A', suit: '♠', red: false });
  assert.deepEqual(cardLabel({ rank: 10, suit: 1 }), { rank: '10', suit: '♥', red: true });
  assert.deepEqual(cardLabel({ rank: 11, suit: 2 }), { rank: 'B', suit: '♦', red: true });
  assert.deepEqual(cardLabel({ rank: 12, suit: 3 }), { rank: 'V', suit: '♣', red: false });
  assert.equal(cardLabel({ rank: 13, suit: 0 }).rank, 'H');
});

test('cardHtml: face-down cards show no rank, face-up cards show rank and suit', () => {
  const down = cardHtml({ rank: 5, suit: 1, up: false });
  assert.match(down, /class="sc down"/);
  assert.doesNotMatch(down, /5/);
  const up = cardHtml({ rank: 12, suit: 1, up: true });
  assert.match(up, /class="sc up red"/);
  assert.match(up, />V</);
  assert.match(up, /♥/);
});

test('columnTops: closer steps for face-down cards, compressed to fit the height', () => {
  const c = col('_1s _2s 3s 4s 5s');
  const tops = columnTops(c, { cardH: 48, maxH: 1000, down: 7, up: 18 });
  assert.deepEqual(tops, [0, 7, 14, 32, 50]);
  assert.deepEqual(columnTops([], { cardH: 48, maxH: 100, down: 7, up: 18 }), []);
  // Too high: face-down steps shrink first, then face-up steps; the last card stays inside.
  const long = col(`_1s _1s _1s _1s _1s ${run('s', 13, 1)}`);
  const fit = columnTops(long, { cardH: 48, maxH: 260, down: 7, up: 18 });
  assert.ok(fit[fit.length - 1] + 48 <= 260 + 0.001);
  assert.ok(fit[1] - fit[0] <= 3 + 1e-9);
  for (let i = 1; i < fit.length; i++) assert.ok(fit[i] > fit[i - 1]);
});

test('bestMove: prefers same suit, then longest run, then a non-empty column, then empty', () => {
  // 7h can go on 8s (col 1), 8h (col 2, same suit) or the empty column 3.
  let s = state(['_2s 7h', '8s', '8h', '']);
  assert.deepEqual(bestMove(s, 0, 1), { type: 'move', from: 0, index: 1, to: 2 });
  // Two same-suit targets: the one making the longest run wins.
  s = state(['_2s 7h', '8h', '10h 9h 8h', '']);
  assert.deepEqual(bestMove(s, 0, 1), { type: 'move', from: 0, index: 1, to: 2 });
  // Only other-suit and empty targets: non-empty first.
  s = state(['_2s 7h', '', '8s']);
  assert.deepEqual(bestMove(s, 0, 1), { type: 'move', from: 0, index: 1, to: 2 });
  // Only an empty column.
  s = state(['_2s 7h', '', '9s']);
  assert.deepEqual(bestMove(s, 0, 1), { type: 'move', from: 0, index: 1, to: 1 });
});

test('bestMove: null for face-down cards, cards under a broken run, and when nothing fits', () => {
  const s = state(['_2s 9s 7h', '8s', '10s 9s', ...Array(7).fill('_1k')]);
  assert.equal(bestMove(s, 0, 0), null); // face down
  assert.equal(bestMove(s, 0, 1), null); // 9s 7h is no run
  assert.equal(bestMove(s, 2, 0), null); // 10s fits nowhere (no empty column)
  assert.deepEqual(bestMove(s, 0, 2), { type: 'move', from: 0, index: 2, to: 1 });
});

test('pushHistory keeps the newest states up to the cap', () => {
  let h = [];
  for (let i = 0; i < HISTORY_CAP + 5; i++) h = pushHistory(h, { n: i });
  assert.equal(h.length, HISTORY_CAP);
  assert.equal(h[0].n, 5);
  assert.equal(h[h.length - 1].n, HISTORY_CAP + 4);
});

test('removalDisplay: shows the completed run still in place, removed card by card from the top', () => {
  const prev = state([`_3s ${run('h', 13, 2)}`, '1h'], { done: [0] });
  const move = { type: 'move', from: 1, index: 0, to: 0 };
  const result = apply(prev, move);
  assert.deepEqual(result.completed, [0]);
  const d = removalDisplay(prev, move, result);
  assert.equal(d.state.columns[0].length, 14);
  assert.equal(d.state.columns[0][0].up, false); // not flipped yet
  assert.equal(d.state.columns[1].length, 0);
  assert.deepEqual(d.state.done, [0]);
  assert.deepEqual(d.runs, [{ column: 0, count: 13, suit: 1 }]);
});

test('removalDisplay works for a deal that completes a run', () => {
  const prev = state([run('s', 13, 2), '5s', '5s', '5s', '5s', '5s', '5s', '5s', '5s', '5s'],
    { stock: ['1s', '2s', '3s', '4s', '6s', '7s', '8s', '9s', '10s', '11s'], suits: 1 });
  const result = apply(prev, { type: 'deal' });
  const d = removalDisplay(prev, { type: 'deal' }, result);
  assert.equal(d.state.columns[0].length, 13);
  assert.equal(d.state.columns[0][12].rank, 1);
  assert.equal(d.state.columns[1].length, 2);
  assert.equal(d.state.stock.length, 0);
  assert.deepEqual(d.runs, [{ column: 0, count: 13, suit: 0 }]);
});

test('restoreSaved accepts a valid save and rejects broken ones', () => {
  const s = deal(2, mulberry32(3));
  const ok = restoreSaved(encodeSave(2, s, [s]));
  assert.equal(ok.level, 2);
  assert.equal(ok.history.length, 1);
  assert.equal(restoreSaved(null), null);
  assert.equal(restoreSaved(encodeSave(4, s, [])), null);
  assert.equal(restoreSaved({ level: 1, state: { columns: [] }, history: [] }), null);
  const { history: _h, ...noHistory } = encodeSave(1, s, []);
  assert.deepEqual(restoreSaved(noHistory).history, []);
});

// Mid-game position with a done pile (the first spades run), face-up runs and a stock.
function midGame() {
  const deck = makeDeck(2);
  const rest = deck.slice(13);
  const columns = [];
  for (let c = 0; c < 10; c++) columns.push([]);
  rest.slice(0, 41).forEach((card, i) => {
    const column = columns[i % 10];
    column.push({ ...card, up: i >= 25 });
  });
  return { suits: 2, columns, stock: rest.slice(41), done: [0] };
}

test('encodeSave stores cards as integers and restoreSaved decodes them exactly', () => {
  const s = midGame();
  const first = deal(2, mulberry32(7));
  const saved = encodeSave(2, s, [first, s]);
  assert.equal(saved.level, 2);
  for (const st of [saved.state, ...saved.history]) {
    for (const c of [...st.columns.flat(), ...st.stock]) assert.ok(Number.isInteger(c));
  }
  const back = restoreSaved(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(back, { level: 2, state: s, history: [first, s] });
  assert.deepEqual(back.state.done, [0]);
  assert.ok(back.state.columns.flat().some((c) => c.up));
  assert.ok(back.state.columns.flat().some((c) => !c.up));
  // 4 suits: id 13..25 is suit 1, id 26..38 suit 2.
  const four = deal(4, mulberry32(9));
  assert.deepEqual(restoreSaved(encodeSave(3, four, [])).state, four);
});

test('restoreSaved rejects corrupt card data', () => {
  const good = encodeSave(2, midGame(), []);
  const broken = (fn) => {
    const copy = JSON.parse(JSON.stringify(good));
    fn(copy);
    return restoreSaved(copy);
  };
  assert.notEqual(broken(() => {}), null);
  assert.equal(broken((x) => { x.state.columns[0][0] = 1.5; }), null);
  assert.equal(broken((x) => { x.state.columns[0][0] = '3'; }), null);
  assert.equal(broken((x) => { x.state.columns[0][0] = -1; }), null);
  assert.equal(broken((x) => { x.state.columns[0][0] = 208; }), null); // id 104
  assert.equal(broken((x) => { x.state.stock[0] = x.state.columns[0][0]; }), null); // duplicate id
  assert.equal(broken((x) => { x.state.stock[0] = x.state.columns[0][0] ^ 1; }), null); // same id, other face
  assert.equal(broken((x) => { x.state.columns[3] = null; }), null);
  assert.equal(broken((x) => { x.state.done = [7]; }), null);
  assert.equal(broken((x) => { x.state.suits = 3; }), null);
  assert.equal(broken((x) => { x.history = [{ ...x.state, stock: [1.5] }]; }), null);
  // The old object format is not accepted either.
  const s = deal(2, mulberry32(3));
  assert.equal(restoreSaved({ level: 2, state: s, history: [] }), null);
});

test('canDrop: only a movable run onto a fitting column; stale indexes never throw', () => {
  const s = state(['_2s 9s 7h', '8s', '10s 9s', '']);
  assert.equal(canDrop(s, 0, 2, 1), true); // 7h on 8s
  assert.equal(canDrop(s, 0, 2, 3), true); // 7h on an empty column
  assert.equal(canDrop(s, 0, 2, 2), false); // 7h on 9s
  assert.equal(canDrop(s, 0, 2, 0), false); // same column
  assert.equal(canDrop(s, 0, 1, 3), false); // 9s 7h is no run
  assert.equal(canDrop(s, 0, 0, 3), false); // face down
  // Indexes from a press that started before the state changed (second finger).
  assert.equal(canDrop(s, 0, 3, 1), false);
  assert.equal(canDrop(s, 3, 0, 1), false);
  assert.equal(canDrop(s, 0, -1, 1), false);
});
