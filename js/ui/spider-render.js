// Spider drawing: card faces, column layout, tableau, done piles and stock.

import { continuesRun } from '../games/spider/rules.js';

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'V', 'H'];

export function cardLabel({ rank, suit }) {
  return { rank: RANKS[rank], suit: SUITS[suit], red: suit === 1 || suit === 2 };
}

export function cardHtml(card) {
  if (!card.up) return '<div class="sc down"></div>';
  const { rank, suit, red } = cardLabel(card);
  return `<div class="sc up${red ? ' red' : ''}"><span class="cr">${rank}<span class="cs">${suit}</span></span><span class="cc">${suit}</span></div>`;
}

// Indexes i where card i+1 lies face-up on face-up card i without continuing the run
// (not the same suit one rank lower). Face-down cards never count.
export function runBreaks(column) {
  const out = [];
  for (let i = 0; i + 1 < column.length; i++) {
    const below = column[i];
    const above = column[i + 1];
    if (below.up && above.up && !continuesRun(below, above)) out.push(i);
  }
  return out;
}

// Top offset of every card in a column. Face-down cards overlap more (`down` step) than
// face-up cards (`up` step); after a run break the next card gets `brk` x `up` extra room.
// When the column is higher than maxH, the face-down steps shrink first (to minDown), then
// the break room (to minBreak px: the accent line still marks the break), then the face-up
// steps, and only if that is not enough all steps scale so the last card still fits.
export function columnTops(column, { cardH, maxH, down, up, brk = 0, minDown = 3, minBreak = 3 }) {
  const n = column.length;
  if (n === 0) return [];
  const isUp = column.slice(0, -1).map((c) => c.up);
  const isBreak = new Array(n).fill(false);
  if (brk > 0) for (const i of runBreaks(column)) isBreak[i] = true;
  const downCount = isUp.filter((u) => !u).length;
  const upCount = isUp.length - downCount;
  const breakCount = isBreak.filter(Boolean).length;
  const room = Math.max(0, maxH - cardH);
  let d = down;
  let u = up;
  let b = brk * up;
  const need = () => downCount * d + upCount * u + breakCount * b;
  if (need() > room && downCount) d = Math.max(Math.min(down, minDown), (room - upCount * u - breakCount * b) / downCount);
  if (need() > room && breakCount) b = Math.max(Math.min(b, minBreak), (room - downCount * d - upCount * u) / breakCount);
  if (need() > room && upCount) u = Math.max(0, (room - downCount * d - breakCount * b) / upCount);
  if (need() > room) {
    const f = room / need();
    d *= f;
    u *= f;
    b *= f;
  }
  const tops = [0];
  for (let i = 0; i < n - 1; i++) tops.push(tops[i] + (isUp[i] ? u + (isBreak[i] ? b : 0) : d));
  return tops;
}

const RATIO = 1.42; // card height / width
const MIN_GAP = 2;
const MIN_DOWN = 3;
const MIN_BREAK = 3;
export const BREAK_ROOM = 0.35; // extra room after a run break, times the face-up step
export const cornerFont = (cardW) => Math.max(14, 0.42 * cardW); // .sc .cr in css/app.css
// Smallest face-up step that still shows the whole corner rank. Measured in Chrome with
// line-height 1 and .cr at top: 1px: the glyphs end at about 0.83 x font + 1.7px with Roboto
// (Android, the target). Segoe UI (Windows) ends at 1.0 x font + 1.7px, so on a desktop the
// deepest columns may clip the foot of a rank by a few pixels.
export const readStep = (cardW) => 0.84 * cornerFont(cardW) + 2;
const WORST_BREAKS = 3; // breaks counted in the deepest column

// Card size for a tableau box of width x height. The width allows ten columns with small
// gaps; the height must hold the deepest column of `maxCards` without scrolling: 5 face-down
// cards at the minimum step, the rest face-up with a few run breaks, every rank readable.
// Wide boxes (landscape) get the largest card that fits, with the columns centred.
export function computeSize(width, height, maxCards = 20) {
  const byWidth = (width - 9 * MIN_GAP) / 10;
  const downs = 5;
  const ups = Math.max(0, maxCards - downs - 1);
  const breaks = Math.min(ups, WORST_BREAKS);
  const fits = (w) => Math.round(w * RATIO) + downs * MIN_DOWN + ups * readStep(w) + breaks * MIN_BREAK <= height;
  let cardW = byWidth;
  if (!fits(cardW)) {
    let lo = 0;
    let hi = byWidth;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    // Never smaller than the full-width portrait card would be on a narrow phone.
    cardW = Math.max(Math.floor(lo * 10) / 10, Math.min(byWidth, 30));
  }
  const gap = cardW === byWidth ? MIN_GAP : Math.min((width - 10 * cardW) / 9, Math.max(4, Math.round(cardW * 0.15)));
  const cardH = Math.round(cardW * RATIO);
  const used = 10 * cardW + 9 * gap;
  return {
    gap,
    cardW,
    cardH,
    left: Math.max(0, (width - used) / 2),
    maxH: height,
    down: Math.max(5, Math.round(cardH * 0.15)),
    up: Math.max(18, Math.round(cardH * 0.4)),
    brk: BREAK_ROOM,
    minDown: MIN_DOWN,
    minBreak: MIN_BREAK,
  };
}

// Sizes from the tableau box.
export function measure(el) {
  return computeSize(el.clientWidth, el.clientHeight);
}

// Column under x (pixels from the left of the tableau box), or null outside the columns.
// A gap belongs to the nearest column.
export function columnAt(x, { cardW, gap, left = 0 }) {
  const pitch = cardW + gap;
  const rel = x - left;
  if (rel < -gap || rel > 10 * pitch) return null;
  return Math.min(9, Math.max(0, Math.floor((rel + gap / 2) / pitch)));
}

// Draws the ten columns. Returns the card elements and top offsets per column.
// `marks`: { source: [col, index] | null, target: col | null } for a hint.
export function renderTableau(el, state, size, marks = {}) {
  const host = el.parentElement || el; // the done piles and stock use the card size too
  host.style.setProperty('--cw', `${size.cardW}px`);
  host.style.setProperty('--ch', `${size.cardH}px`);
  host.style.setProperty('--gap', `${size.gap}px`);
  const tops = state.columns.map((column) => columnTops(column, size));
  el.innerHTML = state.columns.map((column, c) => `
    <div class="scol${column.length ? '' : ' empty'}" data-col="${c}">${column.map(cardHtml).join('')}</div>`).join('');
  const cards = [...el.children].map((colEl, c) => {
    const list = [...colEl.children];
    list.forEach((cardEl, i) => { cardEl.style.top = `${tops[c][i]}px`; });
    for (const i of runBreaks(state.columns[c])) list[i + 1].classList.add('brk');
    return list;
  });
  const { source, target } = marks;
  if (source) cards[source[0]].slice(source[1]).forEach((x) => x.classList.add('hinted'));
  if (target !== null && target !== undefined) {
    const list = cards[target];
    (list.length ? list[list.length - 1] : el.children[target]).classList.add('hinted');
  }
  return { cards, tops, columns: [...el.children] };
}

// Done piles bottom-left: one small king per completed run, plus an empty landing slot.
export function renderDone(el, done) {
  el.innerHTML = done.map((suit) => cardHtml({ rank: 13, suit, up: true })).join('')
    + (done.length < 8 ? '<div class="sc slot"></div>' : '');
  return [...el.children];
}

export function renderStock(el, stock, hinted) {
  const deals = Math.floor(stock.length / 10);
  el.classList.toggle('empty', deals === 0);
  el.classList.toggle('hinted', !!hinted);
  el.setAttribute('aria-label', deals === 1 ? 'Delen, nog 1 keer' : `Delen, nog ${deals} keer`);
  el.innerHTML = `<span class="sc ${deals ? 'down' : 'slot'}"></span><span class="deals">${deals}</span>`;
}
