import { load, save } from './storage.js';

const KEY = 'instellingen';
const THEMES = ['licht', 'donker', 'auto'];
const DEFAULTS = { theme: 'auto', vibrate: true };
const BAR_COLORS = { licht: '#FFF0F4', donker: '#2A1620' };

export function getSettings() {
  const stored = load(KEY, null);
  const s = stored && typeof stored === 'object' ? stored : {};
  return {
    theme: THEMES.includes(s.theme) ? s.theme : DEFAULTS.theme,
    vibrate: typeof s.vibrate === 'boolean' ? s.vibrate : DEFAULTS.vibrate,
  };
}

export function setSettings(partial) {
  const next = { ...getSettings(), ...partial };
  save(KEY, next);
  return getSettings();
}

// One system-preference listener at a time; re-applying replaces it.
let mediaQuery = null;
let mediaListener = null;

export function applyTheme(doc = document) {
  if (mediaQuery && mediaListener) mediaQuery.removeEventListener('change', mediaListener);
  mediaQuery = null;
  mediaListener = null;

  const { theme } = getSettings();
  const set = (value) => {
    doc.documentElement.setAttribute('data-theme', value);
    const bar = typeof doc.querySelector === 'function' && doc.querySelector('meta[name="theme-color"]');
    if (bar) bar.setAttribute('content', BAR_COLORS[value]);
    return value;
  };
  if (theme !== 'auto') return set(theme);
  const mm = globalThis.matchMedia;
  if (typeof mm !== 'function') return set('licht');
  mediaQuery = mm('(prefers-color-scheme: dark)');
  mediaListener = (e) => set(e.matches ? 'donker' : 'licht');
  mediaQuery.addEventListener('change', mediaListener);
  return set(mediaQuery.matches ? 'donker' : 'licht');
}
