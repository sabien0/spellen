// Game screen host: puzzle games get the shared puzzle view, spider its own view.
import { mountPuzzleView } from './puzzle-view.js';
import { mountSpiderView } from './spider-view.js';

// Returns a cleanup function.
export function mountGameScreen(root, game) {
  const view = game.kind === 'puzzle' ? mountPuzzleView(root, game.id) : mountSpiderView(root);
  return () => view.destroy();
}
