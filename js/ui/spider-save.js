// Spider save format: { level, levelNr?, state, history } with every card as one integer.
import { savedLevelNr } from './levels.js';

// Saved form: every card is one integer, id * 2 + (face up ? 1 : 0). The id fixes rank
// and suit (js/games/spider/cards.js: id = set * 13 + rank - 1, suit = set % suits).
const DECK_SIZE = 104;
const encodeCard = (card) => card.id * 2 + (card.up ? 1 : 0);

function encodeState(s) {
  return { suits: s.suits, columns: s.columns.map((c) => c.map(encodeCard)), stock: s.stock.map(encodeCard), done: s.done.slice() };
}

// levelNr is optional: games started before numbered levels have none.
export function encodeSave(level, state, history, levelNr) {
  const out = { level, state: encodeState(state), history: history.map(encodeState) };
  if (levelNr !== undefined && levelNr !== null) out.levelNr = levelNr;
  return out;
}

// Null for anything that is not a well-formed saved state (corrupt or old format).
function decodeState(e) {
  if (!e || typeof e !== 'object' || ![1, 2, 4].includes(e.suits)) return null;
  if (!Array.isArray(e.columns) || e.columns.length !== 10 || !e.columns.every(Array.isArray)) return null;
  if (!Array.isArray(e.stock) || !Array.isArray(e.done) || e.done.length > 8) return null;
  if (!e.done.every((suit) => Number.isInteger(suit) && suit >= 0 && suit < e.suits)) return null;
  const seen = new Set();
  const decodeCard = (n) => {
    if (!Number.isInteger(n) || n < 0 || n >= DECK_SIZE * 2) return null;
    const id = Math.floor(n / 2);
    if (seen.has(id)) return null;
    seen.add(id);
    return { rank: id % 13 + 1, suit: Math.floor(id / 13) % e.suits, up: n % 2 === 1, id };
  };
  const decodeList = (list) => {
    const out = list.map(decodeCard);
    return out.includes(null) ? null : out;
  };
  const columns = e.columns.map(decodeList);
  const stock = decodeList(e.stock);
  if (columns.includes(null) || !stock) return null;
  return { suits: e.suits, columns, stock, done: e.done.slice() };
}

export function restoreSaved(saved) {
  if (!saved || typeof saved !== 'object' || ![1, 2, 3].includes(saved.level)) return null;
  const levelNr = savedLevelNr(saved);
  if (levelNr === null) return null;
  const state = decodeState(saved.state);
  if (!state) return null;
  const history = Array.isArray(saved.history) ? saved.history.map(decodeState) : [];
  if (history.includes(null)) return null;
  return levelNr === undefined ? { level: saved.level, state, history } : { level: saved.level, levelNr, state, history };
}
