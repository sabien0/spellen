import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../js/core/rng.js';
import { deal } from '../js/games/spider/cards.js';
import { apply, isWon, legalMoves } from '../js/games/spider/rules.js';
import { positionKey, solve } from '../js/games/spider/solver.js';
import { findRescue } from '../js/games/spider/rescue.js';
import { levelDeal } from '../js/games/spider/level-deal.js';
import { LEVEL_SEEDS } from '../js/games/spider/level-seeds.js';
import { hintedMove, planMoves, rescueQuestion } from '../js/ui/spider-view.js';

// Fake solver: positions are numbers, winnable up to and including `limit`.
const fake = (limit, calls = []) => (p) => { calls.push(p); return p <= limit ? [`win${p}`] : null; };
const range = (n) => Array.from({ length: n }, (_, i) => i);

test('findRescue: vindt precies de laatste winbare stand', () => {
  for (const n of [1, 2, 3, 10, 137]) {
    for (let limit = 0; limit < n; limit++) {
      const calls = [];
      assert.deepEqual(findRescue(range(n), fake(limit, calls)), { index: limit, path: [`win${limit}`] });
      assert.equal(new Set(calls).size, calls.length, 'geen stand dubbel doorzocht');
      assert.ok(calls.length <= 2 * Math.ceil(Math.log2(n + 1)) + 2);
    }
  }
});

test('findRescue: geen winst te vinden of geen standen geeft null', () => {
  assert.equal(findRescue(range(20), fake(-1)), null);
  assert.equal(findRescue([], fake(5)), null);
});

test('redden na willekeurig spelen: het plan leidt vanaf de geredde stand naar winst', () => {
  const rng = mulberry32(5);
  let state = levelDeal(2, 1);
  const positions = [state];
  for (let i = 0; i < 60; i++) {
    const moves = legalMoves(state);
    if (!moves.length) break;
    state = apply(state, moves[Math.floor(rng() * moves.length)]).state;
    positions.push(state);
  }
  const { index, path } = findRescue(positions);
  let s = positions[index];
  const plan = planMoves(s, path);
  for (let n = 0; n < 2000 && !isWon(s); n++) {
    const move = plan.get(positionKey(s));
    assert.ok(move, 'elke stand op het pad heeft een volgende zet');
    s = apply(s, move).state;
  }
  assert.ok(isWon(s));
});

test('rescueQuestion: enkelvoud en meervoud', () => {
  assert.equal(rescueQuestion(1), '1 zet teruggaan? Vanaf daar is dit spel nog te winnen.');
  assert.equal(rescueQuestion(12), '12 zetten teruggaan? Vanaf daar is dit spel nog te winnen.');
});

test('levelDeal: 100 verschillende vaste spellen voor 2 en 4 kleuren, daarbuiten null', () => {
  for (const [level, suits] of [[2, 2], [3, 4]]) {
    assert.equal(LEVEL_SEEDS[suits].length, 100);
    assert.equal(new Set(LEVEL_SEEDS[suits]).size, 100);
    assert.deepEqual(levelDeal(level, 7), levelDeal(level, 7));
    assert.deepEqual(levelDeal(level, 7), deal(suits, mulberry32(LEVEL_SEEDS[suits][6])));
    assert.equal(levelDeal(level, 101), null);
  }
  assert.equal(levelDeal(1, 1), null);
});

// Guards the list against changes in the deck, the shuffle or the dealing order.
test('levelDeal: steekproef van de vaste spellen is te winnen', () => {
  for (const level of [2, 3]) {
    for (const nr of [1, 2, 3, 40, 100]) {
      const state = levelDeal(level, nr);
      const path = solve(state, { nodeLimit: 50000 });
      assert.ok(path, `niveau ${level} level ${nr}`);
      assert.ok(isWon(path.reduce((s, m) => apply(s, m).state, state)));
    }
  }
});

test('hintedMove: tik op een oplichtende kaart volgt de hint, andere kaarten niet', () => {
  const columns = Array.from({ length: 10 }, () => Array(7).fill(0));
  columns[9] = [];
  const marks = { source: [3, 5], target: 8 };
  const move = { type: 'move', from: 3, index: 5, to: 8 };
  assert.deepEqual(hintedMove(marks, columns, 3, 5), move);
  assert.deepEqual(hintedMove(marks, columns, 3, 6), move);
  assert.deepEqual(hintedMove(marks, columns, 8, 6), move, 'doelkaart');
  assert.equal(hintedMove(marks, columns, 8, 5), null);
  assert.equal(hintedMove(marks, columns, 3, 4), null);
  assert.equal(hintedMove(marks, columns, 2, 5), null);
  assert.deepEqual(hintedMove({ source: [3, 5], target: 9 }, columns, 9, -1), { ...move, to: 9 }, 'lege doelkolom');
  assert.equal(hintedMove({}, columns, 3, 5), null);
  assert.equal(hintedMove({ deal: true }, columns, 3, 5), null);
});
