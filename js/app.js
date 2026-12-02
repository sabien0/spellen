import { applyTheme } from './core/settings.js';
import { findGame } from './games/registry.js';
import { renderHome } from './ui/home.js';
import { renderSettings } from './ui/settings-view.js';
import { mountGameScreen } from './ui/game-host.js';

const root = document.getElementById('app');
let cleanup = null;

function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const hash = location.hash || '#/';
  const m = hash.match(/^#\/spel\/([\w-]+)$/);
  const game = m && findGame(m[1]);
  // #/spel/<id>: kind 'puzzle' -> puzzle view, kind 'spider' -> spider screen (see game-host.js).
  if (game) cleanup = mountGameScreen(root, game);
  else if (hash === '#/instellingen') renderSettings(root);
  else if (hash === '#/' || hash === '#') renderHome(root);
  else { history.replaceState(null, '', '#/'); renderHome(root); }
  window.scrollTo(0, 0);
}

applyTheme();
window.addEventListener('hashchange', route);
route();

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
