# Paul's Arcade

[![CI](https://github.com/PaulAtkins88/JSGames/actions/workflows/ci.yml/badge.svg)](https://github.com/PaulAtkins88/JSGames/actions/workflows/ci.yml)
[![Live site](https://img.shields.io/badge/play-games.paulatkins.com.au-ff3b4e)](https://games.paulatkins.com.au)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Vite](https://img.shields.io/badge/Vite-8-646cff)

A catalogue of small browser games by Paul Atkins, live at
[games.paulatkins.com.au](https://games.paulatkins.com.au).

| Game                                                                      | Where it runs | Built with           |
| ------------------------------------------------------------------------- | ------------- | -------------------- |
| [Pro Court Squash 3D](https://squash-game-w38n.onrender.com/)             | Render        | TypeScript, three.js |
| [Neon Doom Pit](https://paulatkins88.github.io/neon-doom-pit/)            | GitHub Pages  | TypeScript, three.js |
| [Tetris](https://games.paulatkins.com.au/tetris/index.html)               | This repo     | TypeScript, canvas   |
| [Tetris (React)](https://games.paulatkins.com.au/tetris_react/index.html) | This repo     | TypeScript, React    |
| [Snake](https://games.paulatkins.com.au/snake/index.html)                 | This repo     | TypeScript, canvas   |
| [Paperclips](https://paulatkins88.github.io/paperclips/)                  | GitHub Pages  | TypeScript, React    |

## Run it

You need Node 24 (`nvm use` reads `.nvmrc`).

```bash
npm install
npm run dev      # http://localhost:5173
npm run dev:rubble-server   # Rubble Rumble room server on ws://localhost:8787, for the online lobby
npm run verify   # format, typecheck, tests and build
```

## Contributing

Read [`CLAUDE.md`](CLAUDE.md) for the architecture and conventions, [`CONTEXT.md`](CONTEXT.md) for
the vocabulary, and [`docs/adr/`](docs/adr/) for the decisions. Changes go through a pull request
to `main`; merging deploys the site.
