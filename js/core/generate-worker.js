// Web Worker: { id, game, level, seed } -> { id, puzzle } | { id, spiderState } | { id, error }.
import { mulberry32 } from './rng.js';
import { findGame } from '../games/registry.js';
import { SUITS_OF_LEVEL } from '../games/spider/level-deal.js';
import { newWinnableDeal } from '../games/spider/solver.js';

const MAX_ATTEMPTS = 10;

function generateOnce(game, level, seed) {
  const rng = mulberry32(seed);
  if (game.kind === 'spider') {
    const suits = SUITS_OF_LEVEL[level];
    if (!suits) throw new Error(`Onbekend niveau: ${level}`);
    const options = suits === 4 ? { nodeLimit: 50000 } : {};
    return { spiderState: newWinnableDeal(suits, rng, options) };
  }
  return { puzzle: game.engine.generate(level, rng) };
}

export function handleMessage({ id, game, level, seed }) {
  const entry = findGame(game);
  if (!entry) return { id, error: `Onbekend spel: ${game}` };
  let lastError = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return { id, ...generateOnce(entry, level, (seed + attempt) >>> 0) };
    } catch (err) {
      lastError = err;
    }
  }
  return { id, error: String(lastError && lastError.message ? lastError.message : lastError) };
}

if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  globalThis.onmessage = (e) => globalThis.postMessage(handleMessage(e.data));
}
