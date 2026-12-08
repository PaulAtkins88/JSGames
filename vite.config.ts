import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const page = (path: string): string => resolve(import.meta.dirname, path);

// Multi-page app: the catalogue plus one page per locally hosted game.
// Add a game's index.html here when you add the game (see CLAUDE.md).
export default defineConfig({
  build: {
    rolldownOptions: {
      input: {
        catalogue: page('index.html'),
        tetris: page('tetris/index.html'),
        snake: page('snake/index.html'),
        rubbleRumble: page('rubble-rumble/index.html'),
      },
    },
  },
});
