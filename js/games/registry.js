import { engine as sudoku } from './sudoku.js';
import { engine as binair } from './binair.js';
import { engine as suguru } from './suguru.js';
import { engine as kakuro } from './kakuro.js';

// Order is the order on the home screen. Icons are Tabler names (inlined as SVG by the UI).
export const registry = [
  { id: 'spider', name: 'Spider', icon: 'cards', kind: 'spider' },
  { id: sudoku.id, name: sudoku.name, icon: 'grid-3x3', kind: 'puzzle', engine: sudoku },
  { id: binair.id, name: binair.name, icon: 'binary', kind: 'puzzle', engine: binair },
  { id: suguru.id, name: suguru.name, icon: 'layout-grid', kind: 'puzzle', engine: suguru },
  { id: kakuro.id, name: kakuro.name, icon: 'plus', kind: 'puzzle', engine: kakuro },
];

export function findGame(id) {
  return registry.find((g) => g.id === id) || null;
}
