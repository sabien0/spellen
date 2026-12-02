import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  levelSeed, getProgress, markSolved, isSolved, solvedCount, nextUnsolved,
} from '../js/core/progress.js';
import { handleMessage } from '../js/core/generate-worker.js';

function fakeStorage() {
  const m = new Map();
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

beforeEach(() => { globalThis.localStorage = fakeStorage(); });

test('levelSeed is stable and differs per nr and level', () => {
  const a = levelSeed('sudoku', 1, 7);
  assert.equal(a, levelSeed('sudoku', 1, 7));
  assert.notEqual(a, levelSeed('sudoku', 1, 8));
  assert.notEqual(a, levelSeed('sudoku', 2, 7));
  assert.ok(Number.isInteger(a) && a >= 0 && a < 2 ** 32);
});

for (const game of ['sudoku', 'binair', 'suguru', 'kakuro', 'spider']) {
  test(`fixed level seed gives identical puzzle: ${game}`, () => {
    const seed = levelSeed(game, 1, 7);
    const one = handleMessage({ id: 1, game, level: 1, seed });
    const two = handleMessage({ id: 1, game, level: 1, seed });
    assert.equal(one.error, undefined);
    assert.equal(JSON.stringify(one), JSON.stringify(two));
  });
}

test('progress: mark, query, next', () => {
  markSolved('sudoku', 1, 3);
  markSolved('sudoku', 1, 1);
  markSolved('sudoku', 1, 3);
  markSolved('sudoku', 2, 5);
  assert.deepEqual(getProgress('sudoku'), { 1: [1, 3], 2: [5] });
  assert.equal(nextUnsolved('sudoku', 1), 2);
  assert.equal(nextUnsolved('sudoku', 3), 1);
  assert.equal(solvedCount('sudoku'), 3);
  assert.equal(solvedCount('sudoku', 1), 2);
  assert.equal(solvedCount('sudoku', 3), 0);
  assert.ok(isSolved('sudoku', 1, 3));
  assert.ok(!isSolved('sudoku', 1, 2));
  assert.deepEqual(getProgress('binair'), {});
});

test('progress: corrupt storage gives {}', () => {
  globalThis.localStorage.setItem('spellen:voortgang:sudoku', '{kapot');
  assert.deepEqual(getProgress('sudoku'), {});
  globalThis.localStorage.setItem('spellen:voortgang:sudoku', JSON.stringify({ 1: 'x' }));
  assert.deepEqual(getProgress('sudoku'), {});
  globalThis.localStorage.setItem('spellen:voortgang:sudoku', JSON.stringify({ 1: [3, -1, 'a', 2, 2.5, 3], 9: [1], 2: 'x' }));
  assert.deepEqual(getProgress('sudoku'), { 1: [2, 3] });
  globalThis.localStorage.setItem('spellen:voortgang:sudoku', '[1,2]');
  assert.deepEqual(getProgress('sudoku'), {});
});
