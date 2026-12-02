import { load } from '../core/storage.js';

const SPIDER_LEVELS = ['1 kleur', '2 kleuren', '4 kleuren'];

export function levelNames(game) {
  return game.kind === 'spider' ? SPIDER_LEVELS : game.engine.levels;
}

export function loadSaved(gameId) {
  return load(`spel:${gameId}`, null);
}

// Level of a saved session: spider stores it at the top level, puzzles in puzzle.level.
export function savedLevelName(game, saved) {
  if (!saved || typeof saved !== 'object') return null;
  const level = Number.isInteger(saved.level) ? saved.level : saved.puzzle?.level;
  return levelNames(game)[level - 1] || null;
}
