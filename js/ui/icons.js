// Small inline stroke icons (Tabler-style, 24x24, currentColor). No external fonts or CDNs.
const PATHS = {
  cards:
    '<rect x="4" y="5" width="10" height="15" rx="2" transform="rotate(-8 9 12.5)"/>'
    + '<rect x="10" y="4" width="10" height="15" rx="2" transform="rotate(8 15 11.5)"/>',
  'grid-3x3':
    '<rect x="3" y="3" width="18" height="18" rx="2"/>'
    + '<path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
  binary:
    '<rect x="4" y="4" width="6" height="7" rx="3"/>'
    + '<path d="M16 4v7M14 5.5l2-1.5"/>'
    + '<path d="M7 13v7M5 14.5l2-1.5"/>'
    + '<rect x="14" y="13" width="6" height="7" rx="3"/>',
  'layout-grid':
    '<rect x="4" y="4" width="6" height="6" rx="1"/>'
    + '<rect x="14" y="4" width="6" height="6" rx="1"/>'
    + '<rect x="4" y="14" width="6" height="6" rx="1"/>'
    + '<rect x="14" y="14" width="6" height="6" rx="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings:
    '<path d="M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.6 1.1c1.5-.9 3.3.8 2.4 2.4'
    + 'a1.7 1.7 0 0 0 1 2.5c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1 2.6c.9 1.5-.9 3.3-2.4 2.4'
    + 'a1.7 1.7 0 0 0-2.6 1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.5-1c-1.6.9-3.3-.9-2.4-2.4'
    + 'a1.7 1.7 0 0 0-1.1-2.6c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1.1-2.5c-.9-1.6.8-3.3 2.4-2.4'
    + 'a1.7 1.7 0 0 0 2.5-1.1z"/><circle cx="12" cy="12" r="3"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
};

export function icon(name) {
  const body = PATHS[name] || '';
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"`
    + ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
