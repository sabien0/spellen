import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, randInt, shuffle, newSeed } from '../js/core/rng.js';
import { load, save, remove } from '../js/core/storage.js';
import { History } from '../js/core/history.js';
import { emptyGrid, cloneGrid, neighbors8, neighbors4 } from '../js/core/grid.js';

test('mulberry32 is deterministic and in [0,1)', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 5; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test('randInt stays in range; newSeed is a number', () => {
  const r = mulberry32(1);
  for (let i = 0; i < 100; i++) {
    const v = randInt(r, 7);
    assert.ok(Number.isInteger(v) && v >= 0 && v < 7);
  }
  assert.equal(typeof newSeed(), 'number');
});

test('shuffle is deterministic and keeps elements', () => {
  const a = shuffle(mulberry32(7), [1, 2, 3, 4, 5, 6, 7, 8]);
  const b = shuffle(mulberry32(7), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((x, y) => x - y), [1, 2, 3, 4, 5, 6, 7, 8]);
});

function fakeStorage() {
  const m = new Map();
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('storage save/load roundtrip, corrupt JSON removed, remove', () => {
  const ls = fakeStorage();
  globalThis.localStorage = ls;
  save('a', { x: 1 });
  assert.ok(ls.m.has('spellen:a'));
  assert.deepEqual(load('a', null), { x: 1 });
  ls.setItem('spellen:b', '{kapot');
  assert.equal(load('b', 'leeg'), 'leeg');
  assert.equal(ls.m.has('spellen:b'), false);
  assert.equal(load('missing', 5), 5);
  remove('a');
  assert.equal(ls.m.has('spellen:a'), false);
});

test('History push/undo/serialize', () => {
  const h = new History();
  h.push(1); h.push(2); h.push(3);
  assert.equal(h.size, 3);
  assert.equal(h.undo(), 3);
  assert.equal(h.size, 2);
  const h2 = History.fromJSON(h.toJSON());
  assert.equal(h2.undo(), 2);
  assert.equal(h2.undo(), 1);
  assert.equal(h2.undo(), null);
});

test('grid helpers', () => {
  assert.equal(neighbors8(0, 0, 5, 5).length, 3);
  assert.equal(neighbors8(2, 2, 5, 5).length, 8);
  assert.equal(neighbors4(0, 0, 5, 5).length, 2);
  const g = emptyGrid(2, 3, 0);
  assert.deepEqual(g, [[0, 0, 0], [0, 0, 0]]);
  const c = cloneGrid(g); c[0][0] = 1;
  assert.equal(g[0][0], 0);
  assert.equal(emptyGrid(2, 2)[1][1], null);
});
