import { applyTheme } from './core/settings.js';
import { findGame } from './games/registry.js';
import { renderHome } from './ui/home.js';
import { renderSettings } from './ui/settings-view.js';
import { mountGame } from './ui/game-host.js';
import { icon } from './ui/icons.js';
import { levelNames, loadSaved } from './ui/levels.js';

const root = document.getElementById('app');
let cleanup = null;

function goHome() { location.hash = '#/'; }

function gameHeader(game) {
  return `
    <header class="topbar">
      <button class="icon-btn" type="button" data-back aria-label="Terug">${icon('back')}</button>
      <h1 class="small">${game.name}</h1>
    </header>`;
}

function showGame(game, level) {
  root.innerHTML = `${gameHeader(game)}<main class="game"></main>`;
  root.querySelector('[data-back]').addEventListener('click', goHome);
  cleanup = mountGame(root.querySelector('.game'), game.id, level);
}

function renderGameRoute(game) {
  if (loadSaved(game.id)) { showGame(game, null); return; }
  root.innerHTML = `
    ${gameHeader(game)}
    <p class="lead">Kies een niveau</p>
    <div class="level-list">
      ${levelNames(game).map((name, i) => `
        <button class="level-btn" type="button" data-level="${i + 1}">${name}</button>`).join('')}
    </div>`;
  root.querySelector('[data-back]').addEventListener('click', goHome);
  root.querySelectorAll('[data-level]').forEach((btn) => {
    btn.addEventListener('click', () => showGame(game, Number(btn.dataset.level)));
  });
}

function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const hash = location.hash || '#/';
  const m = hash.match(/^#\/spel\/([\w-]+)$/);
  if (m && findGame(m[1])) renderGameRoute(findGame(m[1]));
  else if (hash === '#/instellingen') renderSettings(root);
  else if (hash === '#/' || hash === '#') renderHome(root);
  else { history.replaceState(null, '', '#/'); renderHome(root); }
  window.scrollTo(0, 0);
}

applyTheme();
window.addEventListener('hashchange', route);
route();
