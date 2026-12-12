import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../js/core/rng.js';
import { deal } from '../js/games/spider/cards.js';
import { apply, isWon, legalMoves } from '../js/games/spider/rules.js';
import { positionKey, solve } from '../js/games/spider/solver.js';
import { findRescue, planMoves } from '../js/games/spider/rescue.js';
import { levelDeal } from '../js/games/spider/level-deal.js';
import { LEVEL_SEEDS } from '../js/games/spider/level-seeds.js';
import { encodeSave, hintedMove, rescueQuestion, restoreSaved } from '../js/ui/spider-view.js';

// Fake solver: positions are numbers; `wins(p)` says whether a win is found there.
const fake = (wins, calls = []) => (p) => { calls.push(p); return wins(p) ? [`win${p}`] : null; };
const range = (n) => Array.from({ length: n }, (_, i) => i);

test('findRescue: vindt de laatste stand met winst, ook als de oplosser er een paar mist', () => {
  for (const n of [1, 2, 3, 10, 137]) {
    for (let limit = 0; limit < n; limit++) {
      for (const misses of [() => false, (p) => p % 3 === 1, (p) => p > 0 && p < limit]) {
        const calls = [];
        const wins = (p) => p <= limit && !misses(p);
        const expected = range(n).filter(wins).at(-1);
        assert.deepEqual(findRescue(range(n), { solver: fake(wins, calls) }), { index: expected, path: [`win${expected}`] });
        assert.equal(new Set(calls).size, calls.length, 'geen stand dubbel doorzocht');
      }
    }
  }
});

test('findRescue: tijd op geeft de beste stand tot dan toe', () => {
  let t = 0;
  const result = findRescue(range(100), { solver: (p) => { t += 10; return p <= 60 ? [p] : null; }, budget: 60, now: () => t });
  assert.ok(result.index > 0 && result.index <= 60);
  assert.deepEqual(result.path, [result.index]);
});

test('findRescue: een trage eerste fase gaat niet ten koste van het verfijnen', () => {
  let t = 0;
  const solver = (p) => { t += 1000; return p <= 55 ? [p] : null; };
  const first = findRescue(range(100), { solver, budget: 0, now: () => t });
  const firstPhase = t;
  t = 0;
  const refined = findRescue(range(100), { solver, budget: firstPhase, now: () => t });
  assert.ok(t > firstPhase);
  assert.ok(refined.index > first.index && refined.index <= 55);
});

test('findRescue: geen winst te vinden of geen standen geeft null', () => {
  assert.equal(findRescue(range(20), { solver: fake(() => false) }), null);
  assert.equal(findRescue([], { solver: fake(() => true) }), null);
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

test('opslag: de gevonden route blijft bewaard, en een kapotte route kost het spel niet', () => {
  const start = levelDeal(2, 1);
  const moves = solve(start);
  const state = apply(start, moves[0]).state;
  const saved = JSON.parse(JSON.stringify(encodeSave(2, state, [start], 1, { start, moves })));
  const restored = restoreSaved(saved);
  assert.deepEqual(restored.route, { start, moves });
  assert.equal(planMoves(restored.route.start, restored.route.moves).size, moves.length);
  for (const route of [5, {}, { start: saved.route.start }, { start: { suits: 3 }, moves: [] }]) {
    const other = restoreSaved({ ...saved, route });
    assert.deepEqual(other.state, state);
    assert.equal(other.route, undefined);
  }
  for (const bad of [[[99, 0, 1]], [['x']], [0, 0, 0, 0, 0, 0]]) {
    const other = restoreSaved({ ...saved, route: { ...saved.route, moves: bad } });
    assert.throws(() => planMoves(other.route.start, other.route.moves));
  }
  assert.equal(restoreSaved(encodeSave(2, state, [start], 1)).route, undefined);
});
