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

// Top offset of every card in a column. Face-down cards overlap more (`down` step) than
// face-up cards (`up` step). When the column is higher than maxH, the face-down steps
// shrink first (to minDown), then all steps scale so the last card still fits.
export function columnTops(column, { cardH, maxH, down, up, minDown = 3 }) {
  const n = column.length;
  if (n === 0) return [];
  const isUp = column.slice(0, -1).map((c) => c.up);
  const downCount = isUp.filter((u) => !u).length;
  const upCount = isUp.length - downCount;
  const room = Math.max(0, maxH - cardH);
  let dStep = down;
  let uStep = up;
  if (downCount * dStep + upCount * uStep > room) {
    dStep = Math.max(Math.min(down, minDown), downCount ? (room - upCount * uStep) / downCount : down);
    const need = downCount * dStep + upCount * uStep;
    if (need > room) {
      const f = room / need;
      dStep *= f;
      uStep *= f;
    }
  }
  const tops = [0];
  for (let i = 0; i < n - 1; i++) tops.push(tops[i] + (isUp[i] ? uStep : dStep));
  return tops;
}

// Sizes from the tableau box: ten columns with small gaps, cards about 1.42 times as high as wide.
export function measure(el) {
  const gap = 3;
  const width = el.clientWidth;
  const cardW = (width - 9 * gap) / 10;
  const cardH = Math.round(cardW * 1.42);
  return {
    gap,
    cardW,
    cardH,
    maxH: el.clientHeight,
    down: Math.max(5, Math.round(cardH * 0.15)),
    up: Math.max(18, Math.round(cardH * 0.4)),
  };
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
