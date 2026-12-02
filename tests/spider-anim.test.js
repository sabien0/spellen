import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealOrder, elementsById, flip, measure } from '../js/ui/spider-anim.js';
import { apply } from '../js/games/spider/rules.js';

let nextId = 0;
const card = (rank, up = true) => ({ rank, suit: 0, up, id: nextId++ });

function dealable() {
  const columns = Array.from({ length: 10 }, (_, c) => [card(1, false), card(13 - c)]);
  const stock = Array.from({ length: 20 }, () => card(5, false));
  return { suits: 1, columns, stock, done: [] };
}

// A fake card element: a fixed rect plus the current translate from its style.
function fakeEl(left, top) {
  const el = {
    rect: { left, top },
    style: { transform: '', transition: '' },
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); } },
    getBoundingClientRect() { return { left: el.rect.left, top: el.rect.top, width: 30, height: 42 }; },
  };
  return el;
}

test('dealOrder: the ten dealt cards, columns 0 to 9, the top card of each column', () => {
  const prev = dealable();
  const next = apply(prev, { type: 'deal' }).state;
  const order = dealOrder(prev, next);
  assert.equal(order.length, 10);
  assert.deepEqual(order, next.columns.map((c) => c[c.length - 1].id));
  assert.deepEqual(order, prev.stock.slice(0, 10).map((c) => c.id));
});

test('elementsById and measure: map card ids to elements and rects', () => {
  const columns = [[card(3), card(2)], [card(9)]];
  const els = [[fakeEl(0, 0), fakeEl(0, 20)], [fakeEl(40, 0)]];
  const map = elementsById(columns, els);
  assert.equal(map.size, 3);
  assert.equal(map.get(columns[0][1].id), els[0][1]);
  const rects = measure(map);
  assert.equal(rects.get(columns[1][0].id).left, 40);
  assert.equal(rects.get(columns[0][1].id).top, 20);
});

test('flip: duration 0 resolves, onEach once per moved card, no transforms left', async () => {
  const a = fakeEl(100, 50);
  const b = fakeEl(0, 0);
  const els = new Map([[1, a], [2, b]]);
  const before = new Map([[1, { left: 0, top: 0 }], [2, { left: 0, top: 0 }]]);
  const seen = [];
  await flip(before, els, { duration: 0, onEach: (id) => seen.push(id) });
  assert.deepEqual(seen, [1]); // card 2 did not move
  assert.equal(a.style.transform, '');
  assert.equal(a.style.transition, '');
});

test('flip: glides every moved card with stagger, onEach per card in order, then resolves', async () => {
  const els = new Map([[1, fakeEl(10, 10)], [2, fakeEl(20, 20)], [3, fakeEl(30, 30)]]);
  const before = new Map([[1, { left: 0, top: 0 }], [2, { left: 0, top: 0 }], [3, { left: 0, top: 0 }]]);
  const seen = [];
  const started = Date.now();
  await flip(before, els, { duration: 20, stagger: 10, onEach: (id) => seen.push(id) });
  assert.deepEqual(seen, [1, 2, 3]);
  assert.ok(Date.now() - started >= 35);
  for (const el of els.values()) {
    assert.equal(el.style.transform, '');
    assert.equal(el.style.transition, '');
    assert.equal(el.classList.set.size, 0);
  }
});

test('flip: an aborted animation resolves at once and clears every transform', async () => {
  const els = new Map([[1, fakeEl(10, 10)], [2, fakeEl(20, 20)]]);
  const before = new Map([[1, { left: 0, top: 0 }], [2, { left: 0, top: 0 }]]);
  const ctl = new AbortController();
  const seen = [];
  const done = flip(before, els, { duration: 5000, stagger: 100, onEach: (id) => seen.push(id), signal: ctl.signal });
  assert.match(els.get(2).style.transform, /translate/);
  ctl.abort();
  await done;
  assert.deepEqual(seen, []);
  for (const el of els.values()) {
    assert.equal(el.style.transform, '');
    assert.equal(el.style.transition, '');
    assert.equal(el.classList.set.size, 0);
  }
});
