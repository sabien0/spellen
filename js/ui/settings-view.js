import { getSettings, setSettings, applyTheme } from '../core/settings.js';
import { icon } from './icons.js';
import { goBack } from './nav.js';

const THEMES = [
  { value: 'licht', label: 'Licht' },
  { value: 'donker', label: 'Donker' },
  { value: 'auto', label: 'Automatisch' },
];

export function renderSettings(root) {
  const s = getSettings();
  root.innerHTML = `
    <header class="topbar">
      <button class="icon-btn" type="button" data-back aria-label="Terug">${icon('back')}</button>
      <h1 class="small">Instellingen</h1>
    </header>
    <section class="section">
      <h2 class="section-title" id="weergave">Weergave</h2>
      <div class="segmented" role="radiogroup" aria-labelledby="weergave">
        ${THEMES.map((t) => `<button type="button" role="radio" data-theme-value="${t.value}"
          aria-checked="${s.theme === t.value}">${t.label}</button>`).join('')}
      </div>
    </section>
    <section class="section">
      <div class="row">
        <span id="trillen">Trillen</span>
        <button class="switch" type="button" role="switch" aria-labelledby="trillen"
          aria-checked="${s.vibrate}"></button>
      </div>
    </section>`;

  root.querySelector('[data-back]').addEventListener('click', () => goBack());

  const options = [...root.querySelectorAll('[data-theme-value]')];
  options.forEach((btn) => btn.addEventListener('click', () => {
    setSettings({ theme: btn.dataset.themeValue });
    applyTheme();
    options.forEach((b) => b.setAttribute('aria-checked', String(b === btn)));
  }));

  const sw = root.querySelector('.switch');
  sw.addEventListener('click', () => {
    const next = !getSettings().vibrate;
    setSettings({ vibrate: next });
    sw.setAttribute('aria-checked', String(next));
  });
}
