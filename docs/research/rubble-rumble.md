# Research: an online falling-block battle game

- **Date:** 08/12/2026
- **Status:** research and design, no game code yet. The hosting and network decision is
  [ADR 0003](../adr/0003-block-battle-hosting-and-network-model.md) (Accepted 08/12/2026: Cloudflare
  Durable Objects). The design was settled with Paul on 08/12/2026 (see
  [Design decisions](#design-decisions-grilling-08122026)).
- **Name:** Rubble Rumble (see [Naming](#naming)). The working title was _Block Battle_.

Paul wants an online multiplayer game for Paul's Arcade in the spirit of TetriNET, which he played
with uni friends in the early 2000s: each player has their own board, and special blocks let you
attack the others or save yourself. This document records how TetriNET worked, sketches an
**original** game in the same genre for the browser, compares hosts for its server, and splits the
build into slices that can become GitHub issues.

We study TetriNET only to learn the mechanics and what made it fun. The new game has its own name,
look, special-block set and rules. It does not reuse TetriNET's name, art, block letters or exact
rules, and it does not use "Tetris" or "Tetri-" in any name.

## Contents

1. [How TetriNET worked](#1-how-tetrinet-worked)
2. [Design for the browser](#2-design-for-the-browser)
3. [Hosting options](#3-hosting-options)
4. [Build plan](#4-build-plan)
5. [Sources](#sources)

## Summary

- TetriNET (St0rmCat, 1997) was 2 to 6 players, each on a 12 by 22 board. Clearing lines put
  lettered special blocks on your own board; clearing those collected them; you fired them at a
  player by pressing that player's number. Last player or team standing won.
- Its network model trusted the clients. Each client ran its own board and sent the whole field (or
  a diff) to a server that mostly relayed. Later servers added checks, but none ran the boards, and
  cheating was never fully fixed.
- **Proposed model:** _server-checked placements_. The browser plays its own falling piece with no
  lag. Each time a piece locks, it sends where the piece landed. The server checks the placement
  against its own copy of the board with the same pure rules, then works out line clears, specials
  and attacks itself. About one message a second per player, not 20 to 60.
- **Chosen host:** Cloudflare Durable Objects, one object per room. About A$0 a month at hobby
  traffic, no one-minute wake, and rooms run near Australia. Runner-up: AWS API Gateway WebSocket
  in the existing Amplify backend (about A$3 a month, one vendor, but harder room logic).
- **Build:** ten tracer-bullet slices, from shared pure rules and a solo board to a deployed
  two-player room, then attacks, specials, reconnects and polish.

## 1. How TetriNET worked

### History

- Written by Heiko Niemann (St0rmCat) in 1997 for Windows. It was renamed in beta .84 "because of
  copyrights" [1]. A Tetris Company cease and desist shut down the sequel, TetriNET2, in late 2007;
  it came back in 2010 [2].
- In the original Windows game, one player's client could act as the server ("Server Play") [1].
  Dedicated servers followed: the Linux `tetrinet` server by Andrew Church [13], `tetrinetx` [17]
  [18] and the Java server Jetrix [14] [16].

### Rules

- **Board:** 12 wide by 22 high (`FIELD_WIDTH 12`, `FIELD_HEIGHT 22`) [12] [4]. One next piece is
  shown. No hold piece. Hard drop is allowed [20].
- **Players:** up to 6 [1] [2]. Practice play on your own is allowed [1].
- **Moderator:** the lowest-numbered connected player. Only they can start, stop and pause [1] [6].
- **Teams:** a free-text team name. Teammates are spared classic-mode lines. A team win is recorded
  on the winlist [1] [10].
- **Win:** last player or team standing. Your stack reaching the top is a loss [1] [9]. Winlist
  points: winner 3, last to lose 2, second-last to lose 1 [1].

### Special blocks

- **Earning them:** the server sets "lines per special" and "specials added". Each time you clear
  that many lines, that many special blocks replace random blocks already on your own board [7]
  [10]. Clear a line that holds specials and they go into your inventory, up to a server-set
  capacity; extras are lost [1] [7]. Lines cleared by a special earn nothing [3].
- **Using them:** only the front of the inventory can be used, and the order is fixed. Press a
  player's number (1 to 6) to fire at them, or your own number for helpful blocks. One key discards
  the front special [1] [10].
- **The set:** nine specials, each drawn as a lettered sphere [1] [3] [13]. Six attack: add a junk
  line, remove random blocks, swap fields with the target, turn the target's specials into normal
  blocks, shake each row sideways, and "bombs" that blow apart the blocks around them. Three defend:
  clear the bottom line, empty the whole field, and drop blocks down to fill gaps [1].
  Implementations disagreed on details such as the number of holes in a junk line and how many
  blocks a random clear removes [10].
- **Classic mode:** clearing 2, 3 or 4 lines at once adds 1, 2 or 4 lines to every opponent. A
  single line sends nothing [1] [6] [10].
- **Server settings** sent at the start of each game: starting height, starting level, lines per
  level, level increment, lines per special, specials added, special capacity, block frequencies,
  special frequencies, average levels and classic mode [7] [9]. Variants included "pure" (no
  specials), a timed "add a line to everyone every N seconds" mode, and first-to-seven-tetrises [1]
  [2].

### Networking

- **Transport:** TCP, port 31457 for players and 31458 for spectators [9] [18] [16]. Plain-text,
  space-separated messages, each ended by the byte `0xFF` [11].
- **Login:** the client sends its nickname and version, scrambled with a hash of the server's IP
  address. The Linux server's own source calls this "meaningless encryption" and brute-forces every
  hash because NAT breaks the scheme [8] [9].
- **Main messages** [5] [6] [9]:

  | Message                       | Meaning                                     |
  | ----------------------------- | ------------------------------------------- |
  | `playernum n`                 | your slot, 1 to 6                           |
  | `playerjoin` / `playerleave`  | someone joined or left                      |
  | `team n name`                 | team set or changed                         |
  | `pline` / `gmsg`              | lobby chat and in-game chat                 |
  | `startgame`, `newgame`        | moderator starts the game; the rules string |
  | `pause`, `endgame`            | game state                                  |
  | `f n field`                   | player _n_'s field changed (full or diff)   |
  | `sb target type sender`       | a special was used; target 0 means everyone |
  | `lvl n level`                 | a player's level changed                    |
  | `playerlost n`, `playerwon n` | a loss, and the winner                      |
  | `noconnecting reason`         | connection refused                          |

- **Field updates:** a full update is a 264-character string (one character per cell). A diff
  update lists only changed cells and is sent when fewer than half the cells changed. Diffs were
  added in beta .81 to cut lag [1] [4] [10].
- **Who simulated what:** each client ran its own board, piece randomness, line clears and levels,
  applied incoming specials to itself, and then sent its new field [10]. The server relayed, and
  only checked that a message's player number matched the sender's slot, that the target was
  alive, that start and pause came from the moderator, and that frequencies added to 100. It did
  decide the winner from `playerlost` messages [9].
- **Shared piece sequence:** a 2003 protocol extension (TetriNET 1.14, from Jetrix) added a seed to
  `newgame` so that every client drew the same pieces [14].

### Cheating

Because each client reported its own board, a modified client could send any field or any special.
St0rmCat restricted the swap special and "secured" the login to fight cheating [1]. The `tetrinetx`
author called the protocol holes "nearly impossible to fix" without a new client [19]. Later servers
added defences around the edges: a cheat detector that analyses piece drops, checks on level
updates and classic-mode values, corrupt-field blocking, flood control and buffer-overflow fixes
(`tetrinetx`) [17]; forged-message detection, piece-drop rate control and anti-flood (Jetrix) [15].
**None of them ran the boards on the server** [9] [15] [17].

### What made it fun

- **Six in a lobby, with chat.** Free-for-all or teams such as 3 against 2, plus a moderator and
  kick and ban [1].
- **Specials make it a social game, not a race.** You choose whether to hit the leader, save
  yourself or help a teammate [1] [20]. Inventory became a resource you managed and timed.
- **Big swings.** A well-timed field swap could hand a nearly dead board to the leader. Comebacks
  kept every player in the game until the end.
- **Readable at a glance.** Everyone's board was on screen, so you could see who was in trouble and
  who to target.
- Reviewers at the time rated the network game well above single-player block games [2].

### Successors

TetriNET2 added a hold piece, a ghost piece, more specials and a master server [2]. TetriFast
removed the delay before the next piece [2] [14]. Blocktrix is an alternative client with its own
modes [2] [21]. Open-source servers (`tetrinetx`, Jetrix) and clients (`gtetrinet`, the Linux
console client) exist [13] [14] [26]. We found no maintained browser version with a WebSocket
server.

## 2. Design for the browser

An original game: its own name, its own look in the arcade style (`src/shared/arcade.css`), its own
special set and its own attack rules.

### Design decisions (grilling, 08/12/2026)

Settled with Paul, one question at a time. The rules, protocol and build plan below follow them,
and the words in bold are defined in `CONTEXT.md`.

1. **Platform:** desktop first, phones can play. The keyboard is the main control; a phone gets
   touch controls and taps an opponent's board to aim. Phone polish waits for the polish slice.
2. **Aim:** every player always aims at one opponent. The first aim is the next player along; Tab,
   a number key or a tap changes it. Line-clear attacks and charges fired at others go to the aim.
   When the aimed player is knocked out, the aim moves to the next player still in.
3. **When attacks land:** after the target's next lock, never mid-fall. Attacks wait in the
   target's incoming, shown as a meter beside the board. A player's own Sweep and Settle land the
   same way, so a board only ever changes at a lock.
4. **Cancelling:** a line-clear attack first cancels rows in the attacker's own incoming; only what
   is left goes to the aim. Clearing 4 lines with 1 row incoming cancels it and sends 2.
5. **Charge set:** all 8 from the table below (Rubble, Spike, Tilt, Leech, Echo, Sweep, Settle,
   Shield). Shield now clears the user's incoming. Built in two slices: attacks, then tactics and
   defence.
6. **Bank:** holds 5; a 6th charge is lost. `E` fires the front charge at the aim, `Q` fires it on
   yourself, `R` moves it to the back (three buttons on a phone). An attack charge fired on
   yourself, or a defence charge fired at the aim, does nothing and stays in the bank. Leech only
   works at the aim; Echo only works on yourself.
7. **Earning charges:** every 2 lines a player clears puts 1 charge on a random block in their
   stack (none if the stack is empty); the server picks the block and the kind. The rate is one
   number, to tune after playtests.
8. **Board:** 10 wide by 20 high, the same as Tetris on this site.
9. **No matches:** last player standing wins the round, and the room keeps a tally of round wins
   per player. The host starts each next round. No match state, no "first to N" setting.
10. **Late joiners and drops:** someone who joins mid-round gets a seat and watches until the next
    round. A player who drops mid-round has 30 seconds to rejoin, with their lock deadline paused;
    after that they are knocked out of the round but keep their seat and tally until 2 minutes after
    the drop. If the host leaves
    or drops, the next seat becomes host.
11. **Controls:** the site Tetris keys (arrows, Up rotates, Down soft drop, Space hard drop) plus
    Z to rotate the other way, Tab or 1-6 to change aim, and E, Q and R for the bank. Tab is only
    captured while a round is running, so keyboard users can still leave the game. A ghost piece
    shows where the piece will land. No hold piece.
12. **Name:** Rubble Rumble (see [Naming](#naming)).

### Game rules

- **Board:** 10 wide by 20 high, the same as this repo's Tetris, so the existing shapes and rotation
  carry over. All players share one piece sequence, a seeded 7-bag (each of the seven tetrominoes
  once per bag, in a shuffled order). The server picks the seed for each round.
- **Rooms:** 2 to 6 players. The player who creates the room is the **host**: they change settings
  and start each round. If the host leaves, the next seat takes over.
- **Aim:** each player always aims at one opponent (Tab, 1-6 or a tap on a mini board). Line-clear
  attacks and charges fired at others go to the aim.
- **Line-clear attacks:** clearing 2, 3 or 4 lines at once makes 1, 2 or 3 **rubble** rows (grey
  rows with one gap). They first **cancel** rows in your own incoming; the rest go to your aim. A
  single line makes nothing. The server picks each row's gap column when the rows land and sends
  them in `lockAccepted`, which the page waits for before it spawns the next piece. Rubble that
  pushes a block off the top of the board knocks the player out.
- **Charges (our specials):** every 2 lines you clear puts a **charge** on a random block already in
  your stack. Clear a row that holds a charge and it goes into your **bank** (up to 5; extras are
  lost). Fire the front charge at your aim (`E`) or on yourself (`Q`), or cycle the bank (`R`).
- **The charge set** (original names, icons and colours, no letters). Every effect is a pure
  change to a board or bank, so the server can apply and enforce all of them:

  | Charge | Kind    | Effect                                                  |
  | ------ | ------- | ------------------------------------------------------- |
  | Rubble | attack  | one rubble row on the target                            |
  | Spike  | attack  | a 3-high rubble column in a random column of the target |
  | Tilt   | attack  | shift the target's whole stack one column left or right |
  | Leech  | tactic  | steal the front charge from the target's bank           |
  | Echo   | tactic  | your next line-clear attack sends double                |
  | Sweep  | defence | clear your bottom 2 rows                                |
  | Settle | defence | blocks fall straight down to fill the gaps under them   |
  | Shield | defence | clear your incoming                                     |

  How the attack charges work, settled when they were built (#25): a Rubble charge adds one row to
  the target's incoming, so a line clear can cancel it like any other row. A Spike stacks 3 rubble
  squares on the highest block of a column the server draws (on the floor when the column is empty);
  squares that do not fit push off the top and knock the player out, and a row the spike fills clears
  at the player's next lock. A Tilt shifts every row one column, left or right as the server draws,
  and the square pushed off one side comes back on the other, so no row fills or loses blocks. After
  a lock the server first places earned charges, then lands the incoming rows, then each Spike and
  Tilt in the order they were fired.

  How the tactic and defence charges work, settled when they were built (#26): only a charge fired
  the wrong way stays in the bank. Fired the right way it leaves, even when it does nothing (a
  Shield with nothing incoming, an Echo when one is already ready, a Sweep or Settle past the cap).
  Two exceptions stay: a charge fired at the aim when nobody else is in the round, and a Leech at
  an aim whose bank is empty, because the firer cannot see other banks; the room server tells them
  ("Their bank is empty", the `leechMissed` message). A Leech (at the aim, at once) takes the front charge of the target's
  bank and adds it to the back of the firer's; the Leech leaves the firer's bank first, so there is
  always room, and both players see their bank change. An Echo (on yourself, at once) makes your
  next line-clear attack double: a second Echo while one is ready is used up and adds nothing. At the
  next lock that makes an attack (2 or more lines) the attack rows are doubled first, then cancel
  your own incoming, and the rest is sent as usual; the Echo is used even when the whole attack goes
  to cancelling, and a lock of 0 or 1 lines leaves it ready. It does not touch Rubble charges, and
  it ends with the round. A Sweep (on yourself) waits in your incoming and, after your next lock,
  removes your bottom 2 rows and adds 2 empty rows on top, so everything above drops by 2;
  charges in the swept rows are lost, swept rows do not count as lines cleared, and it cannot
  overflow. A Settle waits the same way and, when it lands, makes the solid blocks (tetromino,
  rubble and charge alike) in every column fall straight down to the floor, in order; a row it
  fills stays until your next lock clears it, like a Spike. A Shield (on yourself, at once) sets
  your incoming rows to 0 and removes waiting Spikes and Tilts; your own waiting Sweeps and Settles
  stay. Sweep and Settle share the 10-charge cap with Spike and Tilt, in fired order, and are lost
  past it. After a lock the order is: bank the cleared rows' charges, cancel and send (with Echo),
  place earned charges, land your own Sweeps and Settles, then the rows, then each Spike and Tilt
  (each kind in fired order), then the knock-out check. Help you fired lands before the attacks, so
  a Sweep can make room for rubble that would otherwise push the stack over the top. Earned charges are drawn from all eight kinds, evenly.
  Rows a Spike or a Settle fills clear with the piece's own at the next lock, so one lock can clear
  more than 4 lines: it sends 3 rubble rows, as 4 lines do, and earns a charge for every 2 lines.

  Effects that only change what a player sees (hiding the board, swapping controls) are left out on
  purpose: the server cannot enforce them, and a modified client could ignore them.

- **When boards change:** an attack waits in the target's **incoming** and lands right after the
  target's next piece locks, before the next piece appears. Your own Sweep and Settle land the same
  way. Incoming is drawn as a meter beside the board so the target sees it coming. This differs
  from TetriNET (where specials hit at once) and removes every race between a falling piece and a
  change to the board.
- **Speed:** gravity speeds up with lines cleared, using the `dropIntervalMs` idea from
  `tetris/src/scoring.ts`.
- **Win:** last player standing wins the round, and the room's **tally** counts round wins. There
  are no matches. Teams come later.

### Authority: who is trusted with what

| Model                                         | How it works                                                                                                                     | Cheating                                                                                     | Server load and latency                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A. Trust the client (TetriNET)                | Client runs everything and sends its board; server relays                                                                        | Easy: send any board or any special                                                          | Tiny                                                                                     |
| B. Server simulates everything (squash style) | Client sends inputs at 20 to 60 Hz; server runs gravity in a tick loop and sends snapshots; client predicts and corrects         | Only inputs are trusted                                                                      | A process with a tick loop; gravity and lock timing feel the network round trip          |
| **C. Server-checked placements (proposed)**   | Client plays its own falling piece and sends each **lock**; server replays it on its own copy of the board with the shared rules | Server owns every board, clear, charge, bank and attack. Client only chooses where pieces go | About one message a second per player; no tick loop; latency only delays what others see |

What the server checks on each lock, using the shared pure rules:

1. It is this player's next piece in the seeded sequence (`pieceIndex` matches).
2. The rotation and position fit the board, and the piece rests (it cannot move down).
3. The position is **reachable** from the spawn point with legal moves (a breadth-first search over
   row, column and rotation: at most 10 × 20 × 4 = 800 states, which is trivial).
4. The timing is plausible: not sooner than a floor per piece (stops instant bots) and not later
   than the gravity deadline plus a grace period. If the deadline passes with no lock, the server
   hard-drops the piece where it spawned and tells the client.

Then the server clears lines, banks charges, places new charges (it picks the random cells), queues
attacks for the target, applies the player's own incoming queue, and replies. Because the server
sends every random choice (the seed, the charge cells, the rubble gap columns), the client applies
the same pure functions and stays in step without a second random generator. If the client's board
ever disagrees, the server's `lockRejected` carries the true board and the client snaps to it.

What is left to cheat: a bot that plays perfect placements. The per-piece time floor limits it.
That is enough for a game among friends.

### Message protocol

JSON over one WebSocket per player, checked at the server with zod schemas (as the squash game does
in `packages/core/src/network/protocolSchema.ts` [S]). Every first message carries
`protocolVersion`, and the shapes of `createRoom`, `joinRoom`, `rejoinRoom` and `error` never
change, so an old client always gets a clean `protocolMismatch` (a squash rule [S]).

```ts
export const PROTOCOL_VERSION = 1;

export type Seat = 1 | 2 | 3 | 4 | 5 | 6;
export type Rotation = 0 | 1 | 2 | 3;
export type ChargeKind = 'rubble' | 'spike' | 'tilt' | 'leech' | 'echo' | 'sweep' | 'settle' | 'shield';
export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'roundOver';

/** A board as rows of cell codes: '.' empty, 'I'..'Z' a piece, 'x' rubble, 'a'..'h' a charge. */
export type BoardRows = readonly string[];

export interface RoomSettings {
  readonly chargesOn: boolean;
}

export interface PlayerSummary {
  readonly seat: Seat;
  readonly name: string;
  readonly ready: boolean;
  readonly connected: boolean;
  readonly inRound: boolean; // false while a late joiner watches
  readonly tally: number; // round wins in this room
}

/** One change the server made to a board, with every random choice already made. */
export type BoardEffect =
  | { readonly kind: 'rubbleRows'; readonly gapColumns: readonly number[] }
  | { readonly kind: 'spike'; readonly column: number }
  | { readonly kind: 'tilt'; readonly direction: -1 | 1 }
  | { readonly kind: 'clearBottomRows'; readonly count: number }
  | { readonly kind: 'settle' }
  | { readonly kind: 'chargesPlaced'; readonly cells: readonly { row: number; col: number; charge: ChargeKind }[] };

export type ClientMessage =
  | { readonly type: 'createRoom'; readonly protocolVersion: number; readonly playerName: string }
  | {
      readonly type: 'joinRoom';
      readonly protocolVersion: number;
      readonly playerName: string;
      readonly roomCode: string;
    }
  | {
      readonly type: 'rejoinRoom';
      readonly protocolVersion: number;
      readonly roomCode: string;
      readonly reconnectToken: string;
    }
  | { readonly type: 'setReady'; readonly ready: boolean }
  | { readonly type: 'updateSettings'; readonly settings: RoomSettings } // host only
  | { readonly type: 'startRound' } // host only
  | {
      readonly type: 'lock';
      readonly pieceIndex: number;
      readonly rotation: Rotation;
      readonly row: number;
      readonly col: number;
    }
  | { readonly type: 'aim'; readonly seat: Seat }
  | { readonly type: 'fireCharge'; readonly at: 'aim' | 'self' }
  | { readonly type: 'cycleBank' }
  | { readonly type: 'chat'; readonly text: string }
  | { readonly type: 'ping'; readonly sentAt: number }
  | { readonly type: 'leave' };

export type ServerMessage =
  | { readonly type: 'welcome'; readonly roomCode: string; readonly seat: Seat; readonly reconnectToken: string }
  | {
      readonly type: 'roomState';
      readonly phase: RoomPhase;
      readonly hostSeat: Seat;
      readonly settings: RoomSettings;
      readonly players: readonly PlayerSummary[];
    }
  | { readonly type: 'roundStarting'; readonly seed: number; readonly startsAt: number }
  | {
      readonly type: 'lockAccepted';
      readonly pieceIndex: number;
      readonly linesCleared: number;
      readonly bank: readonly ChargeKind[];
      readonly effects: readonly BoardEffect[]; // charges placed, then incoming attacks, in order
    }
  | {
      readonly type: 'lockRejected';
      readonly pieceIndex: number;
      readonly board: BoardRows;
      readonly bank: readonly ChargeKind[];
    }
  | { readonly type: 'boardChanged'; readonly seat: Seat; readonly board: BoardRows } // opponents' mini boards
  | { readonly type: 'incoming'; readonly seat: Seat; readonly rows: number } // the incoming meter
  | { readonly type: 'bankChanged'; readonly bank: readonly ChargeKind[] } // after a fire, cycle or Leech
  | { readonly type: 'chargeFired'; readonly from: Seat; readonly to: Seat; readonly charge: ChargeKind }
  | { readonly type: 'knockedOut'; readonly seat: Seat; readonly place: number }
  | { readonly type: 'roundOver'; readonly winner: Seat; readonly standings: readonly Seat[] }
  | { readonly type: 'playerLeft'; readonly seat: Seat; readonly graceMs: number }
  | { readonly type: 'chat'; readonly from: Seat; readonly text: string }
  | { readonly type: 'pong'; readonly sentAt: number }
  | { readonly type: 'error'; readonly code: ErrorCode };

export type ErrorCode =
  | 'invalidMessage'
  | 'protocolMismatch'
  | 'roomNotFound'
  | 'roomFull'
  | 'notHost'
  | 'notInRoom'
  | 'rateLimited'
  | 'serverFull';
```

Sizes: a board is 20 strings of 10 characters, about 250 bytes as JSON, so a `boardChanged` to
five opponents is about 1.3 KB a lock. Far below any frame limit on the hosts below.

### Rooms and join codes

Copy the squash game's rules [S]:

- A 4-character code from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0, O, 1 or I), drawn with a
  crypto random source, redrawn on a collision. A join link is `/rubble-rumble/?room=CODE`.
- `welcome` gives a 128-bit reconnect token. A dropped player has a grace period (30 seconds in a
  round, 2 minutes in the lobby) to `rejoinRoom`; after 30 seconds they are out of the round, and the
  seat is freed after 2 minutes. Every `welcome` brings a new token.
- Limits: message size and rate per connection, failed joins per IP (so codes cannot be guessed),
  connections per IP, an origin check that fails closed, and a protocol-level heartbeat
  (`WebSocketTransport.ts`, `FailedJoinsPerIp.ts`, `ConnectionsPerIp.ts`, `originCheck.ts`,
  `heartbeat.ts` in the squash server [S]).
- Pure room rules that return outcome data, with a thin adapter that does the I/O (the squash
  `RoomLifecycle` / `Room` / `RoomManager` split [S]). Randomness and time are injected so tests
  are deterministic.

### Sharing the rules between browser and server

Today `tetris/src/grid.ts`, `tetrominoes.ts` and `scoring.ts` are pure and tested, but they cannot be
shared as they are:

- `Cell` is `TetrominoName | null`. The battle board also holds rubble and charges.
- `GRID_WIDTH` and `GRID_HEIGHT` are constants inside `canMoveTo` and `createGrid`.
- The falling piece (`ActivePiece`, spawn, move, rotate, hard drop) lives in `tetris/src/main.ts`,
  not in a pure module.

Proposed layout:

```text
src/shared/blocks/            pure, no DOM, no runtime APIs: imported by Tetris, Rubble Rumble and the server
  grid.ts                     Grid<C> generic over the cell type; size read from the grid
  tetrominoes.ts              shapes and rotate (moved from tetris/src)
  piece.ts                    ActivePiece, spawn, move, rotate, hardDrop (moved out of tetris main.ts)
rubble-rumble/                 the game page (one more Vite entry)
  index.html, styles.css
  src/main.ts                 the shell: canvas, input, audio, socket
  src/rules/                  pure battle rules: bag.ts, cells.ts, placement.ts (checks + reachability),
                              charges.ts, attacks.ts, round.ts
  src/protocol/               messages.ts (the union above) and schema.ts (zod)
server/rubble-rumble/          the room server, a thin adapter over rubble-rumble/src/rules
  wrangler.jsonc, src/worker.ts, src/RoomObject.ts, src/room/ (pure room rules and tests)
```

- `Grid<C>` is a real second consumer of the grid code, so extracting it now follows "extract when
  a second consumer appears". `canMoveTo` treats any non-null cell as solid, so it works for both
  cell types.
- Tetris moves onto `src/shared/blocks/` in its own later slice, after PR #13 (Tetris UI) merges,
  so the two changes do not collide.
- The server bundles the same TypeScript source with its own bundler, so there is no package to
  publish and no workspace to set up (the squash game uses a workspace package; this repo has one
  `package.json`, and a folder import is enough).
- New dev dependencies: `zod` (shared schemas), `wrangler` and the Workers types (server only).

## 3. Hosting options

### Load

The proposed model sends little. Estimate for **200 rounds a month**, 4 players on average, 5
minutes a round, a lock every 1.5 seconds:

- Client to server: about 220 messages per player per round (locks, charges, pings), so about
  **180,000 a month**.
- Server to client: each lock goes to every player as a `lockAccepted` or `boardChanged`, so about
  **800,000 a month**.
- Total: about **1 million messages** and about 6,000 connection minutes a month.

For comparison, a squash-style model at 20 messages a second per player would be 10 to 19 million
messages a month [H]. That is what makes per-message pricing (AWS) expensive, and the proposed
model avoids it.

Prices are in AUD at **A$1.524 per US$1** (RBA, 08/12/2026: 0.6561 USD per AUD) [H1].

### Comparison

| Option                                   | Monthly cost at our load                                 | Cold start                           | Nearest region                                | Ops effort and fit                                                                                      |
| ---------------------------------------- | -------------------------------------------------------- | ------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Cloudflare Durable Objects (Free)**    | **A$0**. Paid plan A$7.62 if ever needed                 | Not published; isolates, sub-second  | Created near the first player; Melbourne seen | Low. One object per room. New vendor and a second deploy, outside Amplify                               |
| AWS API Gateway WebSocket + Lambda + DDB | About **A$3** (US$1.30 messages, about US$0.50 DynamoDB) | Lambda, well under a second          | Sydney                                        | Medium to high. Fits the Amplify backend, but room logic must live in DynamoDB with races and no timers |
| Render Free (as squash)                  | A$0, but **shares 750 hours** with the squash server     | **About 1 minute** after 15 min idle | Singapore, about 100 ms                       | Low. Copy the squash server nearly as is. Restarts drop rooms                                           |
| Render 512 MB paid                       | A$10.67                                                  | None                                 | Singapore                                     | Low                                                                                                     |
| Fly.io shared-cpu-1x 256 MB              | A$0 to A$4.24 (inside the A$7.62 allowance)              | About 2 seconds from stopped         | **Sydney**                                    | Medium. Dockerfile, `fly.toml`, a card on file                                                          |

#### Render

- Free web service: sleeps after 15 minutes with no inbound traffic, takes about a minute to wake,
  750 free instance hours a month per workspace, one instance that may restart at any time [H2].
- Regions: Oregon, Ohio, Virginia, Frankfurt, Singapore. None in Australia [H3]. Singapore is about
  90 to 100 ms from Sydney (squash ADR 0001 [S]); that is fine for this game, because only locks
  and attacks cross the network.
- 512 MB paid instance: US$7 (A$10.67) a month, no sleep [H4]. WebSockets have no maximum
  duration; a deploy drops them after a 30-second grace [H5].
- Patterns to reuse: `render.yaml` with `healthCheckPath: /healthz` and a `buildFilter`, an esbuild
  bundle to one file, graceful drain on SIGTERM, and a client `ServerWaker` that polls `/healthz`
  and shows a "server waking" notice [S].
- **Against:** the squash server already uses the same 750 free hours, and a minute's wait at the
  start of every evening's first game.

#### AWS API Gateway WebSocket + Lambda + DynamoDB (Amplify Gen 2)

- Sydney prices: US$1.30 per million messages (metered in 32 KB units) and US$0.325 per million
  connection minutes [H6] [H7]. Lambda: 1 million requests and 400,000 GB-seconds free each month
  [H8]. DynamoDB on demand in Sydney: US$0.71 per million writes, US$0.1425 per million reads [H9].
  The 12-month API Gateway free tier is for new accounts only, so account `476906160450` does not
  get it [H7].
- Limits: 10-minute idle timeout, 2-hour connection maximum, 32 KB frames, 128 KB messages [H10].
  None of these hurt this game.
- Amplify Gen 2 accepts any CDK construct through `backend.createStack()` [H11], and
  `aws-cdk-lib/aws-apigatewayv2` has a stable `WebSocketApi` with `WebSocketLambdaIntegration`
  [H12]. So the room server could sit beside the high-scores Lambda and deploy with the site.
- **Against:**
  - Lambda keeps no memory between calls. Each message loads the room from DynamoDB, checks it and
    writes it back. Two players' locks can arrive at once in two Lambdas, so every write needs a
    version check and a retry.
  - No timers: the countdown, lock deadlines, reconnect grace and room expiry need lazy checks on
    the next message, DynamoDB TTL, or EventBridge Scheduler.
  - Each broadcast is one `PostToConnection` call per player.
  - Local runs need `npx ampx sandbox` and AWS credentials, or an in-memory stand-in.
  - Squash's ADR 0001 rejected this stack because it cannot run a 60 Hz loop [S]. The proposed
    model has no loop, so it is possible here, but it is the most code for the same game.

#### Cloudflare Durable Objects

- A Durable Object is a small single-threaded server with its own memory and storage, addressed by
  name. One object per room (named by the room code) is the documented pattern [H13].
- Free plan: 100,000 requests and 13,000 GB-seconds a day, SQLite storage included [H14]. With the
  WebSocket Hibernation API, the connection counts as one request, **incoming messages are billed at
  20 to 1**, outgoing messages are free, and a sleeping object is not billed for time [H14] [H15].
  Our load is about 10,000 billable requests a month. Workers Paid is US$5 (A$7.62) a month if we
  ever outgrow Free [H16].
- Location: an object is created near the first request that reaches it. Melbourne has been
  observed; an Oceania hint exists but is best effort [H17] [H18].
- Alarms give the object timers (countdown, lock deadline, grace period, room expiry), and the
  object processes one message at a time, so there are no races.
- `wrangler dev` runs the Worker and its objects locally with no account. Deploys go through
  Cloudflare's Git integration or a GitHub Action with an API token.
- **Against:** a new vendor and account for Paul, a second deploy beside Amplify, and the Workers
  runtime rather than Node (the squash server's `ws` code does not carry over; its room rules,
  limits and protocol patterns do).

#### Fly.io

- The smallest machine (shared CPU, 256 MB) in Sydney is about US$2.78 (A$4.24) a month if it runs
  all the time [H19] [H20]. With auto-stop it costs cents, and starts again in about 2 seconds
  [H21].
- The free allowance is US$5 a month, but only with a card on file, and every organisation needs a
  card [H22].
- **Against:** we own a Dockerfile and `fly.toml`, a card on file, and a third platform. The Sydney
  region matters less for this game than for squash.

#### Not worth it

- **Deno Deploy:** shutting down in April 2027 [H23].
- **Railway Hobby:** US$5 a month; regions near Australia not confirmed [H24].
- **PartyKit:** a wrapper over Durable Objects, now part of Cloudflare [H25]. Use Durable Objects
  directly.

### Recommendation

Paul accepted this on 08/12/2026 (ADR 0003), with cost guardrails: the Free plan, no card on the
Cloudflare account, and a three-month usage review.

**Cloudflare Durable Objects on the Free plan, one object per room**, with the browser page served
by Amplify as now. It costs nothing at this traffic, has no one-minute wake, runs near Australia,
and the one-object-per-room model matches the game exactly: in-memory state, one message at a time,
and alarms for timers. The cost is a new account and a second deploy, which Paul sets up once.

If Paul would rather keep a single vendor, the runner-up is **AWS API Gateway WebSocket in the
Amplify backend** (about A$3 a month, Sydney, same deploy), at the price of more room code. Render
Free is the fastest build, because the squash server can be copied, but the minute-long wake and
the shared hours make it the weakest player experience.

## 4. Build plan

Tracer-bullet slices: each one is thin, runs end to end and can be demoed. They are written so they
can become GitHub issues. Every slice ends with `npm run verify` green. The name, the design and the
glossary were settled in the grilling (see [Design decisions](#design-decisions-grilling-08122026)).

1. **Shared block rules.** Add `src/shared/blocks/`: `Grid<C>` with the size taken from the grid,
   tetromino shapes, rotation both ways, and a pure falling-piece module with the ghost position.
   Add the game rules in `rubble-rumble/src/rules/`: cell union, seeded 7-bag, placement check with
   reachability, line clears. Tests only; no page, no Tetris changes.
2. **Solo board page.** `rubble-rumble/index.html` with the arcade top bar and cabinet, the keys
   from decision 11, touch controls, the ghost piece, the seeded bag and the shared rules, playable
   alone. Add it to `rolldownOptions.input` in `vite.config.ts`. Not in `GAMES` yet.
3. **Room server skeleton, local.** `server/rubble-rumble/` Worker and room object, the protocol
   union and zod schemas, and `createRoom`, `joinRoom` and `roomState` working under `wrangler dev`.
   The page gets a lobby: create a room, see the code, join from a second tab, see both names.
4. **Two players, one round.** `setReady`, `startRound` (host), a shared seed, `lock` checked by the
   server, `boardChanged` drawn as mini boards, `knockedOut`, `roundOver` and the tally. Plain
   vitest tests for the pure room rules; one test with two clients against the local server.
5. **Deploy the tracer.** Paul creates the Cloudflare account (Free plan, no card); deploy the
   Worker from `main`; pass its URL to the Vite build as `VITE_RUBBLE_RUMBLE_URL` in the Amplify
   console; origin check for `https://games.paulatkins.com.au`; the cost guardrails in ADR 0003.
   Two people on two networks finish a round. Add the `GAMES` entry (`multiplayer` tag), a
   thumbnail and a CHANGELOG bullet.
6. **Line-clear attacks.** Rubble rows to the aim, cancelling against your own incoming, incoming
   that lands after the next lock, the incoming meter, and aiming by Tab, 1-6 and tap.
7. **Charges, part 1: earning and attacks.** One charge per 2 lines placed by the server, banking
   (5 slots), `fireCharge` and `cycleBank`, and the attack charges Rubble, Spike and Tilt, each a
   pure function with tests.
8. **Charges, part 2: tactics and defence.** Leech, Echo, Sweep, Settle and Shield, and the rule
   that a charge fired the wrong way does nothing and stays in the bank.
9. **Robustness.** Reconnect tokens and the 30-second grace, late joiners watching until the next
   round, host hand-over, lock deadlines and the per-piece time floor, rate and size limits,
   failed joins per IP, and protocol version mismatch.
10. **Polish.** Phone layout for up to five mini boards and touch buttons, sounds that respect the
    music toggle, `prefers-reduced-motion`, chat and quick reactions. Later: teams.

Separate follow-up, after PR #13 merges: **move Tetris onto `src/shared/blocks/`** so both games use
one grid and piece module.

## Naming

Avoid "Tetris", "Tetri-" and "TetriNET" in any name, and avoid TetriNET's letters and sphere art for
specials. Paul chose **Rubble Rumble** on 08/12/2026: rubble is the game's attack, so the name says
what happens. Other ideas were _Stack Scrap_, _Drop Duel_, _Pile-Up Party_ and _Brick Brawl_.

A web search on 08/12/2026 found two small student projects with the same name (a 2D fighting game
listed on RAWG, https://rawg.io/games/rubble-rumble, and an arena shooter from a Michigan State
University course, https://gamedev.msu.edu/rubble-rumble/) and no trademark filing for it. IP
Australia was not searched.

## Sources

TetriNET:

- [1] TetriNET 1.13 manual (St0rmCat), as shipped with the Linux client:
  https://sources.debian.org/src/tetrinet/0.11+CVS20070911-2/tetrinet.txt/
- [2] Wikipedia, "TetriNET": https://en.wikipedia.org/wiki/TetriNET
- [3] iTetrinet wiki, special blocks: https://github-wiki-see.page/m/xale/iTetrinet/wiki/special-blocks
- [4] iTetrinet wiki, field updates: https://github-wiki-see.page/m/xale/iTetrinet/wiki/field-updates
- [5] iTetrinet wiki, server-to-client messages:
  https://github-wiki-see.page/m/xale/iTetrinet/wiki/tetrinet-protocol:-server-to-client-messages
- [6] iTetrinet wiki, client-to-server messages:
  https://github-wiki-see.page/m/xale/iTetrinet/wiki/tetrinet-protocol:-client-to-server-messages
- [7] iTetrinet wiki, new game rules string:
  https://github-wiki-see.page/m/xale/iTetrinet/wiki/new-game-rules-string
- [8] iTetrinet wiki, logging in to a server:
  https://github-wiki-see.page/m/xale/iTetrinet/wiki/logging-in-to-a-server
- [9] Linux tetrinet server source: https://sources.debian.org/src/tetrinet/0.11+CVS20070911-2/server.c/
- [10] Linux tetrinet client game logic: https://sources.debian.org/src/tetrinet/0.11+CVS20070911-2/tetris.c/
- [11] Linux tetrinet sockets: https://sources.debian.org/src/tetrinet/0.11+CVS20070911-2/sockets.c/
- [12] Linux tetrinet header: https://sources.debian.org/src/tetrinet/0.11+CVS20070911-2/tetrinet.h/
- [13] Linux tetrinet README: https://sources.debian.org/src/tetrinet/0.11+CVS20070911-2/README/
- [14] Jetrix developer guide (protocol, 1.14 seed extension): https://jetrix.sourceforge.net/dev-guide.php.html
- [15] Jetrix features: https://jetrix.sourceforge.net/features.php.html
- [16] Jetrix user guide: https://jetrix.sourceforge.net/user-guide.php.html
- [17] tetrinetx ChangeLog: https://sources.debian.org/src/tetrinetx/1.13.16-12.1/ChangeLog/
- [18] tetrinetx manual page: https://backup.salixos.org/daily.0/repo/sbo/15.0/games/tetrinetx/tetrinetx.6
- [19] tetrinetx package notes: https://pkgsrc.se/games/tetrinetx
- [20] Hard Drop wiki, "Tetrinet": https://harddrop.com/wiki/Tetrinet
- [21] Blocktrix (Wikipedia mirror): https://en.wikipedia.com/wiki/Blocktrix
- [26] gtetrinet manual page: https://manpages.debian.org/testing/gtetrinet/gtetrinet.6

Squash game (Paul's repo, read on 08/12/2026):

- [S] `PaulAtkins88/squash-game` on `master`: `docs/adr/0001-hosting.md`, `docs/adr/0002-network-model.md`,
  `packages/core/src/network/protocol.ts`, `protocolSchema.ts`, `parseMessage.ts`,
  `apps/server/src/rooms/` (`RoomManager.ts`, `Room.ts`, `RoomLifecycle.ts`, `FailedJoinsPerIp.ts`,
  `randomness.ts`), `apps/server/src/network/` (`WebSocketTransport.ts`, `ConnectionsPerIp.ts`,
  `originCheck.ts`, `heartbeat.ts`, `healthCheck.ts`), `apps/server/src/shutdown/gracefulShutdown.ts`,
  `apps/web/src/infrastructure/network/ServerWaker.ts`, `render.yaml`.

Hosting (checked 08/12/2026):

- [H] Load at 20 messages a second: our own estimate, same method as above.
- [H1] RBA exchange rates, table F11.1: https://www.rba.gov.au/statistics/tables/csv/f11.1-data.csv
- [H2] Render free instances: https://render.com/docs/free
- [H3] Render regions: https://render.com/docs/regions
- [H4] Render pricing: https://render.com/pricing
- [H5] Render WebSockets: https://render.com/docs/websocket
- [H6] AWS price list, API Gateway, Sydney:
  https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/ap-southeast-2/index.json
- [H7] API Gateway pricing: https://aws.amazon.com/api-gateway/pricing/
- [H8] Lambda pricing: https://aws.amazon.com/lambda/pricing/
- [H9] AWS price list, DynamoDB, Sydney:
  https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/current/ap-southeast-2/index.json
- [H10] API Gateway WebSocket quotas:
  https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-execution-service-websocket-limits-table.html
- [H11] Amplify Gen 2 custom resources: https://docs.amplify.aws/react/build-a-backend/add-aws-services/custom-resources/
- [H12] CDK `WebSocketApi`: https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apigatewayv2.WebSocketApi.html
- [H13] Durable Objects WebSocket best practices: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- [H14] Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- [H15] Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- [H16] Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- [H17] Durable Objects data location: https://developers.cloudflare.com/durable-objects/reference/data-location/
- [H18] Where Durable Objects live (community map): https://where.durableobjects.live/
- [H19] Fly.io pricing (full): https://fly.io/pricing?view=full
- [H20] Fly.io pricing update, 01/10/2026: https://fly.io/pricing-update/
- [H21] Fly.io auto-stop and auto-start: https://docs.fly.io/launch/autostop-autostart/
- [H22] Fly.io billing: https://docs.fly.io/about/pricing
- [H23] Deno Deploy pricing: https://deno.com/deploy/pricing
- [H24] Railway pricing: https://railway.com/pricing
- [H25] Cloudflare acquires PartyKit: https://blog.cloudflare.com/cloudflare-acquires-partykit

Not confirmed: the Durable Objects cold start time, a Sydney (rather than Melbourne) location for
Durable Objects, and Render Singapore latency from Australian homes.
