// Spider cards: 104 cards (8 runs of K..A), dealt over 10 columns plus a stock of 50.
// Suits: 0 = schoppen, 1 = harten, 2 = ruiten, 3 = klaveren.
import { shuffle } from '../../core/rng.js';

export const SUIT_NAMES = ['schoppen', 'harten', 'ruiten', 'klaveren'];
export const COLUMN_SIZES = [6, 6, 6, 6, 5, 5, 5, 5, 5, 5];

export function makeDeck(suits) {
  const cards = [];
  for (let set = 0; set < 8; set++) {
    const suit = set % suits;
    for (let rank = 1; rank <= 13; rank++) cards.push({ rank, suit, up: false, id: cards.length });
  }
  return cards;
}

export function deal(suits, rng) {
  const deck = shuffle(rng, makeDeck(suits));
  let pos = 0;
  const columns = COLUMN_SIZES.map((n) => {
    const column = deck.slice(pos, pos + n);
    pos += n;
    column[n - 1] = { ...column[n - 1], up: true };
    return column;
  });
  return { suits, columns, stock: deck.slice(pos), done: [] };
}
