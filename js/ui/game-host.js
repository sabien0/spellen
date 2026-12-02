// Placeholder game host; Task 9/10 replace the internals with the real game screens.
import { findGame } from '../games/registry.js';
import { requestPuzzle } from '../core/session.js';

const LOADING = `
  <div class="loading" role="status">
    <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
    <p>Puzzel wordt gemaakt…</p>
  </div>`;

// Returns a cleanup function; after cleanup, a late worker result is ignored.
export function mountGame(root, gameId, level) {
  const game = findGame(gameId);
  let alive = true;
  if (!game) {
    root.innerHTML = '<p class="message error">Onbekend spel.</p>';
    return () => { alive = false; };
  }
  if (level === null) {
    root.innerHTML = '<p class="message">Klaar</p>';
    return () => { alive = false; };
  }
  root.innerHTML = LOADING;
  requestPuzzle(gameId, level).then(
    () => { if (alive) root.innerHTML = '<p class="message">Klaar</p>'; },
    () => { if (alive) root.innerHTML = '<p class="message error">Er ging iets mis bij het maken van de puzzel.</p>'; },
  );
  return () => { alive = false; };
}
