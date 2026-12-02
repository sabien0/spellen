import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edgeClasses, pencilHtml, cellHtml } from '../js/ui/renderers.js';
import { hasPlayerInput, nextBinairValue, waveDelays } from '../js/ui/puzzle-view.js';
import { PuzzleSession } from '../js/core/session.js';
import { engine as binair } from '../js/games/binair.js';
import { mulberry32 } from '../js/core/rng.js';

test('edgeClasses: sudoku has thick lines after every third row and column, not at the outer edge', () => {
  const p = { game: 'sudoku', rows: 9, cols: 9 };
  assert.deepEqual(edgeClasses(p, 0, 0), []);
  assert.deepEqual(edgeClasses(p, 0, 2), ['edge-r']);
  assert.deepEqual(edgeClasses(p, 2, 5), ['edge-r', 'edge-b']);
  assert.deepEqual(edgeClasses(p, 8, 8), []);
  assert.deepEqual(edgeClasses(p, 5, 8), ['edge-b']);
});

test('edgeClasses: suguru has thick lines only between different regions', () => {
  const p = { game: 'suguru', rows: 2, cols: 3, regions: [[0, 0, 1], [2, 2, 1]] };
  assert.deepEqual(edgeClasses(p, 0, 0), ['edge-b']);
  assert.deepEqual(edgeClasses(p, 0, 1), ['edge-r', 'edge-b']);
  assert.deepEqual(edgeClasses(p, 0, 2), []);
  assert.deepEqual(edgeClasses(p, 1, 1), ['edge-r']);
});

test('edgeClasses: binair and kakuro have no thick inner lines', () => {
  assert.deepEqual(edgeClasses({ game: 'binair', rows: 6, cols: 6 }, 2, 2), []);
  assert.deepEqual(edgeClasses({ game: 'kakuro', rows: 6, cols: 6 }, 2, 2), []);
});

test('pencilHtml puts each mark in its own slot of a 3x3 grid', () => {
  assert.equal(pencilHtml(new Set()), '');
  const html = pencilHtml(new Set([1, 5, 9]));
  const slots = [...html.matchAll(/<span>(\d?)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(slots, ['1', '', '', '', '5', '', '', '', '9']);
});

test('cellHtml shows a value, else pencil marks', () => {
  assert.equal(cellHtml(7, new Set([1])), '<span class="v">7</span>');
  assert.equal(cellHtml(0, new Set()), '<span class="v">0</span>');
  assert.match(cellHtml(null, new Set([2])), /class="pm"/);
});

test('nextBinairValue cycles empty -> 0 -> 1 -> empty', () => {
  assert.equal(nextBinairValue(null), 0);
  assert.equal(nextBinairValue(0), 1);
  assert.equal(nextBinairValue(1), null);
});

test('hasPlayerInput is false for a fresh puzzle and after undoing everything', () => {
  const puzzle = binair.generate(1, mulberry32(3));
  const s = PuzzleSession.create(puzzle, binair);
  assert.equal(hasPlayerInput(s), false);
  let cell = null;
  for (let r = 0; r < puzzle.rows && !cell; r++) {
    for (let c = 0; c < puzzle.cols && !cell; c++) if (s.isEditable(r, c)) cell = [r, c];
  }
  s.select(...cell);
  s.input(1);
  assert.equal(hasPlayerInput(s), true);
  s.undo();
  assert.equal(hasPlayerInput(s), false);
});

test('hasPlayerInput counts pencil marks', () => {
  const puzzle = { game: 'x', rows: 1, cols: 2, givens: [[5, null]], solution: [[5, 3]] };
  const s = { puzzle, board: [[5, null]], pencil: [[new Set(), new Set([3])]], isEditable: (r, c) => c === 1 };
  assert.equal(hasPlayerInput(s), true);
  s.pencil[0][1].clear();
  assert.equal(hasPlayerInput(s), false);
});

test('waveDelays: lit groups 30 ms per cell, board wave diagonal; none with reduced motion', () => {
  assert.deepEqual(waveDelays([[0, 0], [0, 1], [0, 2]], 'group', false), [0, 30, 60]);
  assert.deepEqual(waveDelays([[0, 0], [1, 2]], 'board', false), [0, 120]);
  assert.deepEqual(waveDelays([[0, 0], [1, 2]], 'board', true), [0, 0]);
});
