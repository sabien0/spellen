// Spider motion helpers: card elements by id, FLIP glides (transform only) and the deal order.

// The cards dealt from the stock, columns 0 to 9: the top card of each column after the deal
// (`next` must still hold them, so for a deal that completes a run pass the display state).
export function dealOrder(prev, next) {
  const dealt = new Set(prev.stock.slice(0, prev.columns.length).map((c) => c.id));
  return next.columns.map((c) => c[c.length - 1]).filter((c) => c && dealt.has(c.id)).map((c) => c.id);
}

// Map card id -> element, from the state's columns and the matching rendered elements.
export function elementsById(columns, cardEls) {
  const map = new Map();
  columns.forEach((column, c) => column.forEach((card, i) => {
    const el = cardEls[c] && cardEls[c][i];
    if (el) map.set(card.id, el);
  }));
  return map;
}

// Screen rect of every element (includes any transform, e.g. a card being dragged).
export function measure(cardEls) {
  const out = new Map();
  for (const [id, el] of cardEls) out.set(id, el.getBoundingClientRect());
  return out;
}

// FLIP: every element whose rect differs from `before` jumps back to its old place with a
// transform and glides to its new place. Cards start `stagger` ms apart; `onStart(id, el)` runs
// as a card sets off, `onEach(id, el)` as it lands. Resolves after the last card. `signal`
// aborts: transforms are cleared at once (classes set by the callbacks are the caller's).
export function flip(before, cardEls, { duration = 200, stagger = 0, onStart, onEach, signal } = {}) {
  const moving = [];
  for (const [id, el] of cardEls) {
    const from = before.get(id);
    if (!from) continue;
    const to = el.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    moving.push({ id, el, dx, dy });
  }
  const land = ({ id, el }) => {
    el.style.transition = '';
    el.style.transform = '';
    el.classList.remove('gliding');
    if (onEach) onEach(id, el);
  };
  if (duration <= 0 || signal?.aborted) {
    if (!signal?.aborted) moving.forEach(land);
    return Promise.resolve();
  }
  for (const m of moving) {
    m.el.classList.add('gliding');
    m.el.style.transition = 'none';
    m.el.style.transform = `translate(${m.dx}px, ${m.dy}px)`;
  }
  if (moving.length) void moving[0].el.offsetWidth; // commit the start positions
  return new Promise((resolve) => {
    const timers = [];
    let left = moving.length;
    const finish = () => {
      for (const t of timers) clearTimeout(t);
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    function abort() {
      for (const m of moving) {
        m.el.style.transition = '';
        m.el.style.transform = '';
        m.el.classList.remove('gliding');
      }
      finish();
    }
    if (!left) { finish(); return; }
    signal?.addEventListener('abort', abort);
    moving.forEach((m, i) => {
      timers.push(setTimeout(() => {
        m.el.style.transition = `transform ${duration}ms ease-out`;
        m.el.style.transform = '';
        if (onStart) onStart(m.id, m.el);
      }, i * stagger));
      timers.push(setTimeout(() => {
        land(m);
        if (--left === 0) finish();
      }, i * stagger + duration));
    });
  });
}
