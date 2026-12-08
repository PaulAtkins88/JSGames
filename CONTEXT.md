# JSGames: Context & Ubiquitous Language

The shared vocabulary for this codebase. Use these terms exactly and avoid the listed synonyms so
code, docs, and conversation stay aligned. The canonical engineering guide is [`CLAUDE.md`](CLAUDE.md).

## Domain language

**Catalogue**: the home page that lists every game, rendered from `GAMES` in
`src/catalogue/games.ts`. The site's public name is Paul's Arcade.
_Avoid_: index, launcher, portal.

**Game**: one entry in the catalogue, the `Game` union. Every game has an `id`, `title`, `blurb`,
`thumbnail`, `tags` and `stack`.

**Local game**: a game built and served from this repo (`LocalGame`, `kind: 'local'`), linked by
a `path` such as `tetris/index.html`.
_Avoid_: internal game, hosted game.

**External game**: a game that lives in another repo and host and is only linked from here
(`ExternalGame`, `kind: 'external'`), opened in a new tab.
_Avoid_: remote game, linked game.

**Tag**: a filter category on the catalogue (`arcade`, `puzzle`, `3d`, `multiplayer`, `idle`).
_Avoid_: genre, category.

**Cabinet**: the arcade-machine frame drawn around a game: one per game on the catalogue, and one
around the board on a local game page (`.cabinet` in `src/shared/arcade.css`). Its parts are the
**sign** (the yellow and red title box), the **screen** (the black bezel) and the **LED readout**
(a label over a glowing number).
_Avoid_: card, tile, panel.

**Shell**: a game's `main.ts`, which owns the canvas, input, audio and loop. Contrast with the pure
logic modules.

**Tick**: one fixed step of game logic, run by the shell's loop when enough time has passed (Snake:
`tickDelay(score)`; Tetris: `dropIntervalMs(score)`).
_Avoid_: frame (a frame is one `requestAnimationFrame` paint, which may run zero or many ticks).

**Tetromino**: one Tetris piece (`TetrominoName`: I, J, L, O, S, T, Z) with a `Shape`, a grid of
0/1 cells.
_Avoid_: block (a block is one filled square), piece in code.

**Grid**: the Tetris board, 10 by 20 `Cell`s, each a `TetrominoName` or `null`.

**Lock**: fixing the falling tetromino into the grid when it cannot move down (`lockPiece`).

**Line clear**: removing full rows after a lock (`clearLines`), scored by `scoreForLines`.

**Hard drop / soft drop**: Space drops the tetromino as far as it goes; Down moves it one row.

**High score table**: the shared Tetris leaderboard, a map of player name to best score. The
high-scores Lambda keeps it in DynamoDB and serves the top 20 (ADR 0002). A **score submission** is
one name and one score sent to it; the server keeps the higher score per name. **Best score** is the player's own top score in `localStorage`.
_Avoid_: leaderboard in code (the type is `HighScores`).

**Snake state**: `GameState` in `snake/src/game.ts`: the snake (a list of `Cell`s, head first),
direction, queued turns, food, score and status.

**Queued turn**: a direction change waiting for the next tick (at most `MAX_QUEUED_TURNS`), so two
quick presses cannot reverse the snake into itself.

## Versioning (trunk-based)

Work off `main`; Conventional Commits + Keep a Changelog; bump the `package.json` version and tag
at release; the package version equals the latest tag; no per-PR bumps. Merging to `main` deploys
to games.paulatkins.com.au through Amplify.
