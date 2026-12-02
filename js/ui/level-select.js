// Numbered level grid for one niveau of a game (shared by the puzzle and Spider screens).
import { getProgress } from '../core/progress.js';
import { icon } from './icons.js';
import { levelNames } from './levels.js';

const CHECK = '<svg class="level-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"'
  + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

// Tiles 1..count; count defaults to max(30, highest solved + 10) rounded up to a multiple of 5.
export function levelGrid(progress, count) {
  const solved = new Set(progress);
  const highest = progress.length ? Math.max(...progress) : 0;
  const total = count ?? Math.ceil(Math.max(30, highest + 10) / 5) * 5;
  let next = 1;
  while (solved.has(next)) next++;
  return Array.from({ length: total }, (_, i) => ({ nr: i + 1, solved: solved.has(i + 1), next: i + 1 === next }));
}

// Renders header (back = onBack) and grid; a tile tap calls onPick(nr).
export function renderLevelSelect(container, { game, level, onPick, onBack }) {
  const progress = getProgress(game.id)[level] || [];
  const tiles = levelGrid(progress);
  container.innerHTML = `
    <header class="topbar">
      <button class="icon-btn" type="button" data-back aria-label="Terug">${icon('back')}</button>
      <span class="title"><h1 class="small">${levelNames(game)[level - 1]}</h1>
        <span class="level">${progress.length} opgelost</span></span>
    </header>
    <div class="level-grid">
      ${tiles.map((t) => `
        <button class="level-tile${t.solved ? ' solved' : ''}${t.next ? ' next' : ''}" type="button" data-nr="${t.nr}"
          aria-label="Level ${t.nr}${t.solved ? ', opgelost' : ''}">${t.nr}${t.solved ? CHECK : ''}</button>`).join('')}
    </div>`;
  container.querySelector('[data-back]').addEventListener('click', () => onBack && onBack());
  container.querySelector('.level-grid').addEventListener('click', (e) => {
    const tile = e.target.closest('[data-nr]');
    if (tile) onPick(Number(tile.dataset.nr));
  });
  const next = container.querySelector('.level-tile.next');
  if (next && next.scrollIntoView && next.getBoundingClientRect().bottom > globalThis.innerHeight) {
    next.scrollIntoView({ block: 'center' });
  }
}
