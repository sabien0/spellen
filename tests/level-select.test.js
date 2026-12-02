import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelGrid } from '../js/ui/level-select.js';
import { levelLabel, savedLevelNr } from '../js/ui/levels.js';
import { encodeSave, restoreSaved } from '../js/ui/spider-view.js';
import { deal } from '../js/games/spider/cards.js';
import { mulberry32 } from '../js/core/rng.js';

test('levelGrid: empty progress gives 30 tiles with level 1 next', () => {
  const grid = levelGrid([]);
  assert.equal(grid.length, 30);
  assert.deepEqual(grid[0], { nr: 1, solved: false, next: true });
  assert.equal(grid.filter((t) => t.next).length, 1);
  assert.equal(grid.filter((t) => t.solved).length, 0);
  assert.deepEqual(grid.map((t) => t.nr), Array.from({ length: 30 }, (_, i) => i + 1));
});

test('levelGrid: grows to the highest solved + 10, rounded up to a multiple of 5', () => {
  const grid = levelGrid([1, 2, 3, 40]);
  assert.equal(grid.length, 50);
  assert.equal(grid.find((t) => t.next).nr, 4);
  assert.equal(grid.filter((t) => t.next).length, 1);
  assert.equal(grid[39].solved, true);
  assert.equal(grid[38].solved, false);
  assert.equal(levelGrid([23]).length, 35);
  assert.equal(levelGrid([21]).length, 35);
  assert.equal(levelGrid([20]).length, 30);
  assert.equal(levelGrid([], 12).length, 12);
});

test('levelGrid: next is the first unsolved level, also past the end of a full grid', () => {
  const all = Array.from({ length: 30 }, (_, i) => i + 1);
  const grid = levelGrid(all);
  assert.equal(grid.length, 40);
  assert.equal(grid.find((t) => t.next).nr, 31);
});

test('savedLevelNr and levelLabel', () => {
  assert.equal(savedLevelNr({ puzzle: {} }), undefined);
  assert.equal(savedLevelNr({ levelNr: 7 }), 7);
  assert.equal(savedLevelNr({ levelNr: 0 }), null);
  assert.equal(savedLevelNr({ levelNr: 2.5 }), null);
  assert.equal(savedLevelNr({ levelNr: '3' }), null);
  assert.equal(savedLevelNr(null), undefined);
  assert.equal(levelLabel('Makkelijk', 4), 'Makkelijk · Level 4');
  assert.equal(levelLabel('Makkelijk'), 'Makkelijk');
  assert.equal(levelLabel('Makkelijk', null), 'Makkelijk');
});

test('spider save: levelNr is stored and restored, optional, and must be an integer >= 1', () => {
  const s = deal(2, mulberry32(5));
  const withNr = JSON.parse(JSON.stringify(encodeSave(2, s, [s], 12)));
  assert.equal(withNr.levelNr, 12);
  assert.deepEqual(restoreSaved(withNr), { level: 2, state: s, history: [s], levelNr: 12 });

  const without = JSON.parse(JSON.stringify(encodeSave(2, s, [])));
  assert.equal('levelNr' in without, false);
  assert.deepEqual(restoreSaved(without), { level: 2, state: s, history: [] });

  for (const bad of [0, -1, 1.5, '3', null]) {
    assert.equal(restoreSaved({ ...without, levelNr: bad }), null, `levelNr ${bad}`);
  }
});
