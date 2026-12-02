// Spider drawing: card faces, column layout, tableau, done piles and stock.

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
    if (!below.up || !above.up) continue;
    if (below.suit !== above.suit || below.rank !== above.rank + 1) out.push(i);
  }
  return out;
}

// Top offset of every card in a column. Face-down cards overlap more (`down` step) than
// face-up cards (`up` step); after a run break the next card gets `brk` x `up` extra room.
// When the column is higher than maxH, the face-down steps shrink first (to minDown),
// then all steps scale so the last card still fits.
export function columnTops(column, { cardH, maxH, down, up, brk = 0, minDown = 3 }) {
  const n = column.length;
  if (n === 0) return [];
  const isUp = column.slice(0, -1).map((c) => c.up);
  const extra = new Array(n).fill(0);
  if (brk > 0) for (const i of runBreaks(column)) extra[i] = brk;
  const downCount = isUp.filter((u) => !u).length;
  const upWeight = isUp.reduce((sum, u, i) => sum + (u ? 1 + extra[i] : 0), 0);
  const room = Math.max(0, maxH - cardH);
  let dStep = down;
  let uStep = up;
  if (downCount * dStep + upWeight * uStep > room) {
    dStep = Math.max(Math.min(down, minDown), downCount ? (room - upWeight * uStep) / downCount : down);
    const need = downCount * dStep + upWeight * uStep;
    if (need > room) {
      const f = room / need;
      dStep *= f;
      uStep *= f;
    }
  }
  const tops = [0];
  for (let i = 0; i < n - 1; i++) tops.push(tops[i] + (isUp[i] ? uStep * (1 + extra[i]) : dStep));
  return tops;
}

const RATIO = 1.42; // card height / width
const MIN_GAP = 2;
const MIN_DOWN = 3;
export const BREAK_ROOM = 0.35; // extra room after a run break, times the face-up step
export const cornerFont = (cardW) => Math.max(14, 0.42 * cardW); // .sc .cr in css/app.css

// Card size for a tableau box of width x height. The width allows ten columns with small
// gaps; the height must hold the deepest column of `maxCards` (5 face-down cards at the
// minimum step, the rest face-up with the rank still readable) without scrolling.
// Wide boxes (landscape) get the largest card that fits, with the columns centred.
export function computeSize(width, height, maxCards = 20) {
  const byWidth = (width - 9 * MIN_GAP) / 10;
  const downs = 5;
  const ups = Math.max(0, maxCards - downs - 1);
  const fits = (w) => w * RATIO + downs * MIN_DOWN + ups * (cornerFont(w) + 2) <= height;
  let cardW = byWidth;
  if (!fits(cardW)) {
    let lo = 0;
    let hi = byWidth;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    // Never smaller than the full-width portrait card would be on a narrow phone.
    cardW = Math.max(Math.floor(lo * 2) / 2, Math.min(byWidth, 30));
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
