import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navigate, goBack } from '../js/ui/nav.js';

function fakes(state = null) {
  const calls = [];
  const hist = {
    state,
    pushState(s, _t, url) { calls.push(['push', s, url]); this.state = s; },
    back() { calls.push(['back']); },
  };
  const loc = { replace(url) { calls.push(['replace', url]); } };
  const win = { dispatchEvent(e) { calls.push(['dispatch', e.type]); } };
  return { calls, hist, loc, win };
}

test('navigate pushes an in-app entry and triggers routing', () => {
  const f = fakes();
  navigate('#/spel/sudoku', f.hist, f.win, (type) => ({ type }));
  assert.deepEqual(f.calls, [['push', { inApp: true }, '#/spel/sudoku'], ['dispatch', 'hashchange']]);
});

test('goBack goes back in history when the entry was pushed in-app', () => {
  const f = fakes({ inApp: true });
  goBack(f.hist, f.loc);
  assert.deepEqual(f.calls, [['back']]);
});

test('goBack replaces the entry with home when opened directly (no in-app entry)', () => {
  for (const state of [null, {}, { inApp: false }]) {
    const f = fakes(state);
    goBack(f.hist, f.loc);
    assert.deepEqual(f.calls, [['replace', '#/']]);
  }
});
