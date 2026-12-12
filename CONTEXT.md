# JSGames: Context & Ubiquitous Language

The shared vocabulary for this codebase. Use these terms exactly and avoid the listed synonyms so
code, docs, and conversation stay aligned. The canonical engineering guide is [`CLAUDE.md`](CLAUDE.md).

## Domain language

**Catalogue**: the home page that lists every game, rendered from `GAMES` in
`src/catalogue/games.ts`. The site's public name is Paul's Arcade. Rubble Rumble is in `GAMES` only
when the build has a room server (`VITE_RUBBLE_RUMBLE_URL`, or the local one under `npm run dev`).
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

## Rubble Rumble language

Rubble Rumble is the online falling-block battle game for 2 to 6 players (ADR 0003, and the design
in `docs/research/rubble-rumble.md`).

**Room**: a group of 2 to 6 players who joined with the same join code and play rounds together.
_Avoid_: lobby (the lobby is the room's screen between rounds), game, session

**Join code**: the 4 characters that name a room, drawn from 32 that cannot be misread (no 0, O, 1
or I). A **join link** is the Rubble Rumble page with `?room=CODE`.
_Avoid_: room ID, PIN

**Lobby**: the room's screen between rounds: who is in which seat, who is host, and the join code
and link.
_Avoid_: waiting room

**Room server**: the Cloudflare Worker and the Durable Object per room in `server/rubble-rumble/`
(ADR 0003). The Durable Object is a thin adapter over pure room rules.
_Avoid_: backend, lobby server

**Host**: the player in a room who changes its settings and starts each round.
_Avoid_: owner, admin, moderator

**Seat**: a player's place in a room, numbered 1 to 6. A seat keeps its tally across rounds and
through a short disconnect.
_Avoid_: slot, player number

**Round**: one game in a room, from the countdown until one player is left standing.
_Avoid_: match, game

**Knocked out**: out of the current round, because the stack reached the top or the player did not
come back in time after a disconnect.
_Avoid_: dead, lost, topped out

**Reconnect**: taking a seat back after the connection drops, with the **reconnect token** the room
server gave in `welcome` (`rejoinRoom`). The page does it by itself, and again after a reload, since
the token is kept per browser tab.
_Avoid_: resume, rejoin as a noun

**Grace**: how long a dropped player's seat waits for them. In a round they have 30 seconds before
they are **knocked out**; either way the seat is freed 2 minutes after the drop. Leaving on purpose
frees it at once.
_Avoid_: timeout, reconnect window

**Watching**: seeing every board in a round without playing it: a player who joined mid-round, or
who was knocked out, until the next round.
_Avoid_: spectating, late join as a state

**Tally**: the count of round wins for each player in a room.
_Avoid_: score, leaderboard, win list

**Aim**: the one opponent a player is attacking right now. Every player always has an aim while
they are in the round.
_Avoid_: target (a target is whoever a single charge is fired at, which may be yourself)

**Bag**: the seeded 7-bag. Every player in a round gets the same piece sequence from the round's
seed (`pieceAt`).
_Avoid_: randomiser, queue

**Placement**: the lock a browser sends (`pieceIndex`, rotation, row, column). The server accepts it
only if it is the next piece, fits, rests and is reachable from the spawn point (`checkPlacement`).
_Avoid_: move, drop

**Ghost piece**: the outline showing where the falling tetromino will land, the same position a hard
drop goes to (`landingPiece`).

**Rubble**: grey blocks pushed up from the bottom of a board by an attack, a row at a time, each
row with one gap.
_Avoid_: garbage, junk lines

**Incoming**: what is waiting to land on a player: their own Sweeps and Settles, rubble rows (a
line-clear attack or a Rubble charge), and each Spike and Tilt fired at them. They land right after
that player's next lock, never while a tetromino is falling, in that order (each kind in the order
fired), so help a player fired lands before the attacks.
_Avoid_: pending, queue (in prose)

**Cancel**: a line-clear attack removing rows from the attacker's own incoming before anything is
sent to their aim.
_Avoid_: block, counter, offset

**Charge**: a special power carried by one block in a player's stack, and banked when that block's
row is cleared. There are eight kinds: Rubble, Spike, Tilt, Leech, Echo, Sweep, Settle and Shield.
_Avoid_: special, power-up, item

**Bank**: the charges a player holds, ready to fire: up to 5, the **front charge** first. `E` fires
the front charge at the aim, `Q` on yourself, and `R` moves it to the back. A charge fired the wrong
way (Rubble, Spike, Tilt or Leech on yourself; Echo, Sweep, Settle or Shield at the aim) does nothing
and stays in the bank. A charge fired the right way leaves it, even if it ends up doing nothing; only a
charge fired at the aim with nobody else in the round stays, and a Leech at an aim whose bank is empty
(the page says "Their bank is empty").
_Avoid_: inventory

**Attack charge**: Rubble (one rubble row), Spike (3 rubble squares stacked on the highest block of a
random column) and Tilt (every row shifts one column left or right, the square pushed off one side
coming back on the other). Fired at the aim, they wait in the target's incoming.
_Avoid_: weapon

**Tactic charge**: Leech (fired at the aim: takes the front charge of their bank and adds it to the back
of yours; with nothing to take it stays in your bank) and Echo (fired on yourself: your next line-clear attack is doubled, once).

**Defence charge**: Sweep (clears your bottom 2 rows), Settle (every block falls straight down to the
floor of its column) and Shield (clears your incoming rows, Spikes and Tilts). Fired on yourself; Sweep
and Settle wait in your incoming and land after your next lock, before any rubble or attack charges;
Shield works at once.

## Versioning (trunk-based)

Work off `main`; Conventional Commits + Keep a Changelog; bump the `package.json` version and tag
at release; the package version equals the latest tag; no per-PR bumps. Merging to `main` deploys
to games.paulatkins.com.au through Amplify.
