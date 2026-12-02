import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnAt, columnTops, computeSize, runBreaks } from '../js/ui/spider-render.js';

let nextId = 9000;
const SUIT = { s: 0, h: 1, r: 2, k: 3 };
function card(token) {
  const up = !token.startsWith('_');
  const t = up ? token : token.slice(1);
  return { rank: Number(t.slice(0, -1)), suit: SUIT[t.slice(-1)], up, id: nextId++ };
}
const col = (text) => (text.trim() ? text.trim().split(/\s+/).map(card) : []);

// The deepest realistic column of 20: never more than 5 face-down cards (the deal), then
// 15 face-up cards: a full heart run and two spades on top (one break).
const tallest20 = () => col('_1s _1s _1s _1s _1s 13h 12h 11h 10h 9h 8h 7h 6h 5h 4h 3h 2h 1h 13s 12s');

test('runBreaks: a face-up card that does not continue the suit run marks a break', () => {
  assert.deepEqual(runBreaks(col('9s 8s 7h 6h')), [1]);
  assert.deepEqual(runBreaks(col('9s 8s 7s')), []);
  assert.deepEqual(runBreaks(col('9s 7s 6s 5h')), [0, 2]);
  assert.deepEqual(runBreaks([]), []);
  assert.deepEqual(runBreaks(col('8s')), []);
});

test('runBreaks: face-down cards never count', () => {
  assert.deepEqual(runBreaks(col('_2h _5s 9s 8s')), []);
  assert.deepEqual(runBreaks(col('_9s _3h 4s')), []);
});

test('columnTops: a break adds extra room (brk x face-up step) before the next card', () => {
  const tops = columnTops(col('_1s 9s 8s 7h 6h'), { cardH: 48, maxH: 1000, down: 7, up: 20, brk: 0.35 });
  assert.deepEqual(tops, [0, 7, 27, 54, 74]);
  // Without the option the layout is unchanged.
  assert.deepEqual(columnTops(col('_1s 9s 8s 7h 6h'), { cardH: 48, maxH: 1000, down: 7, up: 20 }), [0, 7, 27, 47, 67]);
});

test('columnTops: with breaks a long column still fits and stays in order', () => {
  const c = col('_1s _1s _1s _1s _1s 9s 4h 7s 2h 10s 5h 8s 3h 6s 1h 9h 8h 7h 6h 5h');
  const tops = columnTops(c, { cardH: 60, maxH: 300, down: 6, up: 20, brk: 0.35, minDown: 3 });
  assert.ok(tops[tops.length - 1] + 60 <= 300 + 1e-6);
  for (let i = 1; i < tops.length; i++) assert.ok(tops[i] > tops[i - 1]);
});

test('computeSize: portrait uses the full width with small gaps', () => {
  const s = computeSize(375, 700, 20);
  assert.ok(s.cardW >= 34, `cardW ${s.cardW}`);
  assert.ok(s.gap >= 2);
  assert.ok(10 * s.cardW + 9 * s.gap <= 375 + 1e-6);
  assert.ok(Math.abs(s.cardH - s.cardW * 1.42) <= 1);
  assert.equal(s.maxH, 700);
  assert.equal(s.brk, 0.35);
});

test('computeSize: landscape cards are bigger than portrait and a 20-card column fits', () => {
  const portrait = computeSize(375, 700, 20);
  const s = computeSize(812, 375, 20);
  assert.ok(s.cardW > portrait.cardW, `landscape ${s.cardW} vs portrait ${portrait.cardW}`);
  assert.ok(10 * s.cardW + 9 * s.gap <= 812 + 1e-6);
  assert.ok(s.left >= 0);
  const tops = columnTops(tallest20(), s);
  assert.ok(tops[tops.length - 1] + s.cardH <= 375 + 1e-6);
  // The ranks stay readable: the face-up step is at least the corner font size.
  const font = Math.max(14, 0.42 * s.cardW);
  assert.ok(tops[tops.length - 1] - tops[tops.length - 2] >= font, `step ${tops[19] - tops[18]} < font ${font}`);
});

test('computeSize: columns are centred when the height limits the card size', () => {
  const s = computeSize(640, 360, 20);
  const used = 10 * s.cardW + 9 * s.gap;
  assert.ok(Math.abs(s.left - (640 - used) / 2) < 1e-6);
});

test('columnAt: finds the column under x, also with centred columns', () => {
  const size = { cardW: 40, gap: 6, left: 100 };
  assert.equal(columnAt(100, size), 0);
  assert.equal(columnAt(139, size), 0);
  assert.equal(columnAt(146, size), 1);
  assert.equal(columnAt(100 + 9 * 46 + 39, size), 9);
  assert.equal(columnAt(50, size), null);
  assert.equal(columnAt(100 + 10 * 46 + 20, size), null);
  assert.equal(columnAt(0, { cardW: 35, gap: 2 }), 0);
  assert.equal(columnAt(37 * 3 + 1, { cardW: 35, gap: 2 }), 3);
});
