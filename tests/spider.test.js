import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deal } from '../js/games/spider/cards.js';
import { legalMoves, apply, canDeal, isWon } from '../js/games/spider/rules.js';
import { solve, newWinnableDeal, hint, positionKey } from '../js/games/spider/solver.js';
import { mulberry32 } from '../js/core/rng.js';

let nextId = 1000;
// Card from a token like '13s' (rank + suit letter: s/h/r/k); a '_' prefix means face down.
const SUIT = { s: 0, h: 1, r: 2, k: 3 };
function card(token) {
  const up = !token.startsWith('_');
  const t = up ? token : token.slice(1);
  return { rank: Number(t.slice(0, -1)), suit: SUIT[t.slice(-1)], up, id: nextId++ };
}
function col(text) {
  return text.trim() ? text.trim().split(/\s+/).map(card) : [];
}
function state(cols, { stock = [], done = [], suits = 1 } = {}) {
  const columns = [];
  for (let i = 0; i < 10; i++) columns.push(col(cols[i] || ''));
  return { suits, columns, stock: stock.map((t) => card('_' + t)), done: done.slice() };
}
const isMove = (m, from, index, to) => m.type === 'move' && m.from === from && m.index === index && m.to === to;
const has = (moves, from, index, to) => moves.some((m) => isMove(m, from, index, to));
const fullRun = (suit) => Array.from({ length: 13 }, (_, i) => `${13 - i}${suit}`).join(' ');

test('deal: 104 unieke kaarten, kolomlengtes, stapel 50, alleen bovenste open', () => {
  for (const suits of [1, 2, 4]) {
    const s = deal(suits, mulberry32(7));
    assert.equal(s.suits, suits);
    assert.deepEqual(s.columns.map((c) => c.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
    assert.equal(s.stock.length, 50);
    assert.deepEqual(s.done, []);
    const all = [...s.columns.flat(), ...s.stock];
    assert.equal(new Set(all.map((c) => c.id)).size, 104);
    for (const c of s.columns) c.forEach((k, i) => assert.equal(k.up, i === c.length - 1));
    assert.ok(s.stock.every((k) => !k.up));
    // Each suit appears 104/suits times, each rank 8 times.
    const bySuit = new Map();
    for (const k of all) bySuit.set(k.suit, (bySuit.get(k.suit) || 0) + 1);
    assert.deepEqual([...bySuit.keys()].sort(), [0, 1, 2, 3].slice(0, suits));
    for (const n of bySuit.values()) assert.equal(n, 104 / suits);
    for (let r = 1; r <= 13; r++) assert.equal(all.filter((k) => k.rank === r).length, 8);
  }
});

test('legalMoves: aflopende reeks van één kleur op één hoger of lege kolom', () => {
  const s = state(['_5s 9h 8h 7h', '10s', '8h 7s', '9s 8h 6h', '', '13h 12h', '9h']);
  const moves = legalMoves(s);
  assert.ok(has(moves, 0, 1, 1)); // 9h 8h 7h op 10s
  assert.ok(has(moves, 0, 3, 2) === false); // 7h op 7s: niet één hoger
  assert.ok(has(moves, 0, 2, 6)); // 8h 7h op 9h
  assert.ok(has(moves, 0, 1, 4)); // naar lege kolom
  assert.ok(!has(moves, 2, 0, 1) && !has(moves, 2, 0, 6)); // 8h 7s: gemengde reeks
  assert.ok(!has(moves, 3, 0, 4) && !has(moves, 3, 1, 4)); // 9s 8h 6h: niet aflopend
  assert.ok(has(moves, 3, 2, 4));
  assert.ok(!has(moves, 0, 0, 4)); // dichte kaart
  assert.ok(!moves.some((m) => m.type === 'deal')); // lege kolom
});

test('canDeal: lege kolom en lege stapel', () => {
  const withEmpty = state(['1s', '1s', '1s', '1s', '1s', '1s', '1s', '1s', '1s', ''], { stock: Array(10).fill('2s') });
  assert.deepEqual(canDeal(withEmpty), { ok: false, reason: 'Vul eerst alle lege kolommen.' });
  const full = state(Array(10).fill('1s'), { stock: Array(10).fill('2s') });
  assert.deepEqual(canDeal(full), { ok: true });
  assert.equal(canDeal(state(Array(10).fill('1s'))).ok, false);
  assert.ok(legalMoves(full).some((m) => m.type === 'deal'));
});

test('apply: zet draait de nieuwe bovenste kaart om en is puur', () => {
  const s = state(['_5s 9h', '10h']);
  const before = JSON.stringify(s);
  const r = apply(s, { type: 'move', from: 0, index: 1, to: 1 });
  assert.equal(JSON.stringify(s), before);
  assert.equal(r.flipped, true);
  assert.deepEqual(r.completed, []);
  assert.equal(r.state.columns[0].length, 1);
  assert.equal(r.state.columns[0][0].up, true);
  assert.deepEqual(r.state.columns[1].map((k) => k.rank), [10, 9]);
  const r2 = apply(r.state, { type: 'move', from: 1, index: 1, to: 2 });
  assert.equal(r2.flipped, false);
});

test('apply: volledige K–A van één kleur verdwijnt', () => {
  const run = fullRun('s').split(' ');
  const s = state(['_3h ' + run.slice(0, 12).join(' '), '2h 1s']);
  const before = JSON.stringify(s);
  const r = apply(s, { type: 'move', from: 1, index: 1, to: 0 });
  assert.equal(JSON.stringify(s), before);
  assert.deepEqual(r.completed, [0]);
  assert.equal(r.state.done.length, 1);
  assert.deepEqual(r.state.done, [0]);
  assert.equal(r.state.columns[0].length, 1);
  assert.equal(r.state.columns[0][0].up, true);
  assert.equal(r.flipped, true);
});

test('apply: delen legt op elke kolom een open kaart en ruimt reeksen op', () => {
  const run = fullRun('h').split(' ');
  const cols = Array(10).fill('5s');
  cols[3] = run.slice(0, 12).join(' ');
  const stock = ['9s', '9s', '9s', '1h', '9s', '9s', '9s', '9s', '9s', '9s', '4s'];
  const s = state(cols, { stock, suits: 2 });
  const r = apply(s, { type: 'deal' });
  assert.equal(r.state.stock.length, 1);
  assert.deepEqual(r.completed, [3]);
  assert.deepEqual(r.state.done, [1]);
  assert.equal(r.state.columns[3].length, 0);
  for (const i of [0, 1, 2, 4, 5, 6, 7, 8, 9]) {
    assert.equal(r.state.columns[i].length, 2);
    assert.ok(r.state.columns[i][1].up);
  }
  assert.equal(s.stock.length, 11);
});

test('isWon', () => {
  assert.equal(isWon(state([], { done: [0, 0, 0, 0, 0, 0, 0, 0] })), true);
  assert.equal(isWon(state(['1s'])), false);
  assert.equal(isWon(state([], { stock: ['1s'] })), false);
});

function replay(s, moves) {
  let cur = s;
  for (const m of moves) {
    const legal = legalMoves(cur);
    assert.ok(legal.some((l) => (l.type === 'deal' ? m.type === 'deal' : isMove(m, l.from, l.index, l.to))), `illegale zet ${JSON.stringify(m)}`);
    cur = apply(cur, m).state;
  }
  return cur;
}

for (const [suits, seed] of [[1, 1], [1, 2], [1, 3], [2, 1]]) {
  test(`newWinnableDeal(${suits}, mulberry32(${seed})) is te winnen`, () => {
    const s = newWinnableDeal(suits, mulberry32(seed));
    assert.equal(s.suits, suits);
    assert.equal(s.stock.length, 50);
    const sol = solve(s, { nodeLimit: 200000 });
    assert.ok(Array.isArray(sol) && sol.length > 0);
    assert.equal(isWon(replay(s, sol)), true);
  });
}

test('hint: geeft de winnende zet bij gewonnen-op-één-zet-na', () => {
  const run = fullRun('s').split(' ');
  const s = state(['', '', run.slice(0, 12).join(' '), '', '', '1s'], { done: [0, 0, 0, 0, 0, 0, 0] });
  const h = hint(s);
  assert.ok(isMove(h, 5, 0, 2), JSON.stringify(h));
  assert.equal(isWon(apply(s, h).state), true);
});

test('hint: zinvolle legale zet, geen nutteloze zet, null als er niets is', () => {
  const s = deal(2, mulberry32(5));
  const h = hint(s);
  assert.ok(h);
  const legal = legalMoves(s);
  assert.ok(legal.some((l) => (l.type === 'deal' ? h.type === 'deal' : isMove(h, l.from, l.index, l.to))));
  // Alleen nutteloze zetten (hele kolom naar lege kolom), geen stapel: null.
  const stuck = state(['5s', '', '9h']);
  assert.equal(hint(stuck), null);
});

test('hint: zonder oplossing een heuristische zet, maar geen terugzet', () => {
  const filler = Array(7).fill('5k');
  // Niet te winnen (onvolledige set), maar 9h omleggen draait een kaart om.
  const h = hint(state(['_3h 9h', '10s', '10r', ...filler]));
  assert.ok(isMove(h, 0, 1, 1) || isMove(h, 0, 1, 2), JSON.stringify(h));
  // Enige zet schuift 9h van de ene 10 naar de andere: die zet is terug te draaien, dus null.
  assert.equal(hint(state(['10s 9h', '10r', ...filler])), null);
});

test('positionKey: exacte stand, kolomvolgorde en open/dicht tellen mee', () => {
  const a = state(['5s', '9h']);
  assert.equal(positionKey(a), positionKey(state(['5s', '9h'])));
  assert.notEqual(positionKey(a), positionKey(state(['9h', '5s'])));
  assert.notEqual(positionKey(a), positionKey(state(['_5s', '9h'])));
  assert.notEqual(positionKey(a), positionKey(state(['5s', '9h'], { stock: ['1s'] })));
});

for (const [suits, seed] of [[2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [4, 4]]) {
  test(`hints volgen (${suits} kleuren, seed ${seed}) herhaalt nooit een stand`, () => {
    let s = deal(suits, mulberry32(seed));
    const seen = [positionKey(s)];
    for (let step = 0; step < 150 && !isWon(s); step++) {
      const h = hint(s, { seen });
      if (!h) break;
      const legal = legalMoves(s);
      assert.ok(legal.some((l) => (l.type === 'deal' ? h.type === 'deal' : isMove(h, l.from, l.index, l.to))));
      s = apply(s, h).state;
      const k = positionKey(s);
      assert.ok(!seen.includes(k), `stand herhaald na ${step + 1} hints: ${JSON.stringify(h)}`);
      seen.push(k);
    }
  });
}
