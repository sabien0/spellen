// Fixed level seeds and per-game progress (solved level numbers per difficulty).
import { load, save } from './storage.js';

const LEVELS = ['1', '2', '3'];
const key = (gameId) => `voortgang:${gameId}`;

export function levelSeed(gameId, level, nr) {
  const text = `${gameId}:${level}:${nr}`;
  let h = 0x811C9DC5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function getProgress(gameId) {
  const raw = load(key(gameId), null);
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const lv of LEVELS) {
    const list = raw[lv];
    if (!Array.isArray(list)) continue;
    const nums = [...new Set(list.filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
    if (nums.length) out[lv] = nums;
  }
  return out;
}

export function markSolved(gameId, level, nr) {
  if (!LEVELS.includes(String(level)) || !Number.isInteger(nr) || nr < 1) return;
  const progress = getProgress(gameId);
  const list = progress[level] || [];
  if (list.includes(nr)) return;
  progress[level] = [...list, nr].sort((a, b) => a - b);
  save(key(gameId), progress);
}

export function isSolved(gameId, level, nr) {
  return (getProgress(gameId)[level] || []).includes(nr);
}

export function solvedCount(gameId, level) {
  const progress = getProgress(gameId);
  if (level !== undefined) return (progress[level] || []).length;
  return Object.values(progress).reduce((sum, list) => sum + list.length, 0);
}

export function nextUnsolved(gameId, level) {
  const solved = new Set(getProgress(gameId)[level] || []);
  let nr = 1;
  while (solved.has(nr)) nr++;
  return nr;
}
