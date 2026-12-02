import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getSettings, setSettings, applyTheme } from '../js/core/settings.js';

function fakeStorage() {
  const m = new Map();
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

function fakeDoc() {
  const attrs = {};
  return {
    attrs,
    documentElement: {
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => (k in attrs ? attrs[k] : null),
    },
  };
}

function fakeMatchMedia(dark) {
  const listeners = [];
  const mql = {
    matches: dark,
    addEventListener: (type, fn) => { if (type === 'change') listeners.push(fn); },
    removeEventListener: (type, fn) => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
  return {
    fn: () => mql,
    set(value) { mql.matches = value; listeners.slice().forEach((l) => l({ matches: value })); },
  };
}

beforeEach(() => {
  globalThis.localStorage = fakeStorage();
  delete globalThis.matchMedia;
});

test('getSettings on empty storage returns defaults', () => {
  assert.deepEqual(getSettings(), { theme: 'auto', vibrate: true });
});

test('setSettings merges and persists', () => {
  setSettings({ theme: 'donker' });
  const s = getSettings();
  assert.equal(s.theme, 'donker');
  assert.equal(s.vibrate, true);
  assert.ok(globalThis.localStorage.m.has('spellen:instellingen'));
  setSettings({ vibrate: false });
  assert.deepEqual(getSettings(), { theme: 'donker', vibrate: false });
});

test('getSettings ignores invalid stored values', () => {
  globalThis.localStorage.setItem('spellen:instellingen', JSON.stringify({ theme: 'paars', vibrate: 'ja' }));
  assert.deepEqual(getSettings(), { theme: 'auto', vibrate: true });
});

test('applyTheme with auto follows prefers-color-scheme and listens for changes', () => {
  const mm = fakeMatchMedia(true);
  globalThis.matchMedia = mm.fn;
  const doc = fakeDoc();
  applyTheme(doc);
  assert.equal(doc.attrs['data-theme'], 'donker');
  mm.set(false);
  assert.equal(doc.attrs['data-theme'], 'licht');
});

test('applyTheme with explicit theme ignores the system', () => {
  const mm = fakeMatchMedia(true);
  globalThis.matchMedia = mm.fn;
  setSettings({ theme: 'licht' });
  const doc = fakeDoc();
  applyTheme(doc);
  assert.equal(doc.attrs['data-theme'], 'licht');
  mm.set(true);
  assert.equal(doc.attrs['data-theme'], 'licht');
});

test('applyTheme without matchMedia falls back to licht for auto', () => {
  const doc = fakeDoc();
  applyTheme(doc);
  assert.equal(doc.attrs['data-theme'], 'licht');
});

test('buzz vibrates with the right pattern only when enabled and supported', async () => {
  const { buzz } = await import('../js/core/feedback.js');
  const calls = [];
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { vibrate: (p) => calls.push(p) }, configurable: true });
  try {
    buzz('tick'); buzz('lit'); buzz('win');
    assert.deepEqual(calls, [[10], [15], [30, 60, 30, 60, 60]]);
    setSettings({ vibrate: false });
    buzz('win');
    assert.equal(calls.length, 3);
    setSettings({ vibrate: true });
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
    assert.doesNotThrow(() => buzz('tick'));
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved);
  }
});
