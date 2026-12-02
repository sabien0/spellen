import { registry } from '../games/registry.js';
import { icon } from './icons.js';
import { levelLabel, loadSaved, savedLevelName, savedLevelNr } from './levels.js';
import { navigate } from './nav.js';
import { solvedCount } from '../core/progress.js';

function subline(game) {
  const saved = loadSaved(game.id);
  if (!saved) {
    const total = solvedCount(game.id);
    return total > 0 ? `${total} opgelost` : 'Nieuw spel';
  }
  const name = savedLevelName(game, saved);
  return name ? `${levelLabel(name, savedLevelNr(saved))} · bezig` : 'Bezig';
}

export function renderHome(root) {
  root.innerHTML = `
    <header class="topbar">
      <h1>Spellen</h1>
      <button class="icon-btn" type="button" data-go="#/instellingen" aria-label="Instellingen">${icon('settings')}</button>
    </header>
    <ul class="game-list">
      ${registry.map((g) => `
        <li>
          <button class="card" type="button" data-go="#/spel/${g.id}">
            ${icon(g.icon)}
            <span class="card-text">
              <span class="card-name">${g.name}</span>
              <span class="card-sub">${subline(g)}</span>
            </span>
          </button>
        </li>`).join('')}
    </ul>`;
  root.querySelectorAll('[data-go]').forEach((el) => {
    el.addEventListener('click', () => navigate(el.dataset.go));
  });
}
