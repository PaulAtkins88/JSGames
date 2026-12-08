# Tetris Game

A browser implementation of classic Tetris, written in TypeScript and built with Vite as part of the JSGames catalogue.

## Features

- Classic Tetris gameplay with a next piece preview
- Score tracking, with a best score saved in your browser
- Online high score table
- Pieces speed up as your score rises
- Start (Restart once a game is under way) and pause buttons, plus theme music with a mute toggle
- Keyboard and touch (swipe) controls

## How to play

1. Click Start to begin a game. The theme music starts on your first click.
2. Control the falling piece:
   - Left / Right arrow: move sideways
   - Down arrow: soft drop
   - Up arrow: rotate
   - Space: hard drop
   - Touch: swipe left or right to move, swipe down to soft drop, swipe up to rotate
3. Fill a whole row to clear it. Clearing several rows at once scores more (50, 100, 200 or 400 points).
4. The game ends when a new piece has no room to appear. If your score makes the top 20 you can enter your name.
5. Pause stops and resumes the game. Restart begins a fresh game.
6. High scores opens the shared table. Escape, Close or a click outside it closes it.

## Development

From the repository root:

- `npm run dev` serves the catalogue and games with hot reload
- `npm test` runs the unit tests
- `npm run verify` runs formatting, type checking, tests and a build

Pure game logic (grid, tetrominoes, scoring) lives in `src/` with no DOM access and is covered by Vitest tests. `src/main.ts` wires it to the canvas, audio and input, and `src/datastore.ts` handles high scores in S3.

## Acknowledgements

Created by Paul Atkins, with assistance from [GitHub Copilot](https://copilot.github.com/). Audio from [Boom Pack 1](https://opengameart.org/content/boom-pack-1) by dklon.

## Licence

This project is open source and available under the [MIT Licence](LICENSE).
