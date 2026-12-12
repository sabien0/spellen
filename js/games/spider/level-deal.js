// Fixed deals of the first numbered levels with 2 and 4 suits, from easy to hard.
import { mulberry32 } from '../../core/rng.js';
import { deal } from './cards.js';
import { LEVEL_SEEDS } from './level-seeds.js';

export const SUITS_OF_LEVEL = { 1: 1, 2: 2, 3: 4 };

// Null for levels without a fixed deal (1 suit, and numbers past the list): those are
// shuffled and checked by the generation worker.
export function levelDeal(level, nr) {
  const suits = SUITS_OF_LEVEL[level];
  const seed = LEVEL_SEEDS[suits]?.[nr - 1];
  return seed === undefined ? null : deal(suits, mulberry32(seed));
}
