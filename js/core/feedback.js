import { getSettings } from './settings.js';

const PATTERNS = { tick: [10], lit: [15], win: [30, 60, 30, 60, 60] };

export function buzz(kind) {
  const pattern = PATTERNS[kind];
  const nav = globalThis.navigator;
  if (!pattern || !nav || typeof nav.vibrate !== 'function') return;
  if (!getSettings().vibrate) return;
  try { nav.vibrate(pattern); } catch { /* ignore */ }
}

// Adds className, removes it when the animation ends (with a timeout fallback).
export function flash(elements, className = 'lit') {
  for (const el of elements) {
    if (!el) continue;
    el.classList.remove(className);
    void el.offsetWidth; // restart the animation if it was already running
    el.classList.add(className);
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      el.classList.remove(className);
      el.removeEventListener('animationend', end);
    };
    el.addEventListener('animationend', end);
    setTimeout(end, 1000);
  }
}
