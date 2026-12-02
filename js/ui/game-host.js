// Game screen host: puzzle games get the shared puzzle view; spider still has a placeholder
// (level picker + generation) that Task 10 replaces with the real spider view.
import { requestPuzzle } from '../core/session.js';
import { icon } from './icons.js';
import { levelNames, loadSaved } from './levels.js';
import { mountPuzzleView } from './puzzle-view.js';

// Returns a cleanup function.
export function mountGameScreen(root, game) {
  if (game.kind === 'puzzle') {
    const view = mountPuzzleView(root, game.id);
    return () => view.destroy();
  }
  return mountSpiderPlaceholder(root, game);
}

// ---- spider placeholder (Task 10) ----

const LOADING = `
  <div class="loading" role="status">
    <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
    <p>Puzzel wordt gemaakt…</p>
  </div>`;

function mountSpiderPlaceholder(root, game) {
  let alive = true;
  const header = `
    <header class="topbar">
      <button class="icon-btn" type="button" data-back aria-label="Terug">${icon('back')}</button>
      <h1 class="small">${game.name}</h1>
    </header>`;
  const show = (html) => {
    root.innerHTML = `${header}${html}`;
    root.querySelector('[data-back]').addEventListener('click', () => { location.hash = '#/'; });
  };
  const generate = (level) => {
    show(LOADING);
    requestPuzzle(game.id, level).then(
      () => { if (alive) show('<p class="message">Klaar</p>'); },
      () => { if (alive) show('<p class="message error">Er ging iets mis bij het maken van de puzzel.</p>'); },
    );
  };
  if (loadSaved(game.id)) show('<p class="message">Klaar</p>');
  else {
    show(`
      <p class="lead">Kies een niveau</p>
      <div class="level-list">
        ${levelNames(game).map((name, i) => `
          <button class="level-btn" type="button" data-level="${i + 1}">${name}</button>`).join('')}
      </div>`);
    root.querySelectorAll('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => generate(Number(btn.dataset.level)));
    });
  }
  return () => { alive = false; };
}
