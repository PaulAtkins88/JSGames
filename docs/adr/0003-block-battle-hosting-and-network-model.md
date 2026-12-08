# ADR 0003: Block Battle hosting and network model

- **Status:** Accepted
- **Date:** 08/12/2026
- **Research:** [docs/research/rubble-rumble.md](../research/rubble-rumble.md)

_Block Battle_ was the working title. On 08/12/2026 Paul named the game **Rubble Rumble**, and the
folder and variable names below use that name. The file name of this ADR is unchanged so links
keep working.

## Context

We want an online falling-block battle game for 2 to 6 players, in the spirit of TetriNET but
original: each player has a board, line clears and special blocks ("charges") attack an opponent,
and the last player standing wins. Players gather in a room with a short join code.

This is the site's first real-time game. Today the site is static pages on Amplify, plus one
Lambda function URL and one DynamoDB table for Tetris high scores (ADR 0002). Two decisions go
together, because the network model decides what the server must do and so where it can run:

1. **Who is trusted with what.** TetriNET trusted each client to report its own board, and its
   servers never fully stopped cheating (research section 1). The squash game runs the whole
   simulation on the server at 60 Hz, which needs a long-running process with a tick loop.
2. **Where the room server runs.** It needs inbound WebSockets, a little memory per room and some
   timers. Players are mostly in Australia. Cost should stay near zero for a hobby site, and the
   upkeep small.

Prices are in AUD at A$1.524 per US$1 (RBA, 08/12/2026). Load assumed: 200 rounds a month, 4
players, 5 minutes each, about 1 million WebSocket messages a month under the model below.

## Decision 1: server-checked placements

The browser plays its own falling piece with no network delay. Each time a piece **locks**, the
browser sends `{ pieceIndex, rotation, row, col }`. The server keeps the true copy of every board
and checks each lock with the same pure rules the browser uses:

- it is the player's next piece in the round's seeded sequence;
- it fits, rests, and is reachable from the spawn point with legal moves;
- it arrived within a plausible time (a floor per piece and a gravity deadline).

The server then clears lines, banks and places charges, and queues attacks. An attack lands on the
target right after the target's next lock, so a falling piece never races an attack. The server
sends every random choice (seed, charge cells, rubble gaps), so clients apply the same pure
functions and stay in step. A rejected lock comes back with the true board.

The rules live in pure TypeScript modules (`src/shared/blocks/` and `rubble-rumble/src/rules/`) that
the page and the server both import. The protocol is a TypeScript discriminated union with zod
schemas, versioned as in the squash game.

Why: the server owns every board, clear, bank and attack, so a modified client cannot fake them;
it is about one message a second per player, not 20 to 60; there is no tick loop, so the server
can be event-driven; and network latency only delays what others see, never your own piece.

Left open: a bot that plays perfect placements. The per-piece time floor limits it, which is
enough for a game among friends.

## Decision 2: hosting

### Options considered

#### A. Cloudflare Durable Objects, Free plan (chosen)

One Durable Object per room, named by the room code, behind a small Worker. The page stays on
Amplify and connects with a WebSocket URL passed to Vite as `VITE_RUBBLE_RUMBLE_URL`.

- **Cost:** A$0. Free plan: 100,000 requests and 13,000 GB-seconds a day. With the WebSocket
  Hibernation API, incoming messages bill at 20 to 1 and outgoing are free, so our load is about
  10,000 requests a month. Workers Paid is A$7.62 a month if ever needed.
- **Good:**
  - Each room has its own memory and handles one message at a time: no races, no database round
    trip per message.
  - Alarms cover the countdown, lock deadlines, reconnect grace and room expiry.
  - No one-minute wake. Objects are created near the first player (Melbourne observed).
  - `wrangler dev` runs it locally with no account, so local play never touches production.
- **Bad:**
  - A new vendor and account, and a second deploy beside Amplify (Cloudflare's Git integration or
    a GitHub Action with an API token).
  - The Workers runtime, not Node: the squash server's `ws` code does not carry over (its room
    rules, limits and protocol patterns do).
  - Cold start time and a Sydney location are not published.

#### B. AWS API Gateway WebSocket + Lambda + DynamoDB in the Amplify backend (runner-up)

A `WebSocketApi` from `aws-cdk-lib/aws-apigatewayv2` in a custom stack in `amplify/backend.ts`,
Lambda handlers for connect, disconnect and messages, and a DynamoDB table for rooms.

- **Cost:** about A$3 a month (US$1.30 per million messages in Sydney, about US$0.50 of DynamoDB,
  Lambda inside the free tier). This account is too old for the 12-month API Gateway free tier.
- **Good:** one vendor, Sydney, the same account, budget alert and deploy as the site; the
  infrastructure is code in this repo.
- **Bad:**
  - Lambda has no memory between calls. Every message loads the room, checks it and writes it back,
    with a version check and retry because two locks can arrive at once.
  - No timers: deadlines and expiry need lazy checks, DynamoDB TTL or EventBridge Scheduler.
  - A broadcast is one `PostToConnection` call per player.
  - Local runs need `npx ampx sandbox` with AWS credentials, or an in-memory stand-in.
  - A model with a tick loop (squash style) would not fit at all, and per-message pricing makes it
    the costliest option if the message rate grows.

#### C. Render Free web service, as the squash game does

A Node `ws` server in Singapore from a `render.yaml`, copying the squash server's rooms, limits,
graceful drain and `ServerWaker`.

- **Cost:** A$0; A$10.67 a month for the 512 MB paid instance that never sleeps.
- **Good:** the fastest build: the squash server patterns copy over almost as they are. Singapore's
  latency is fine for this model.
- **Bad:** a free service sleeps after 15 minutes and takes **about a minute** to wake, so the
  first game of every session waits. The 750 free hours a month are shared with the squash server.
  A free instance may restart at any time, which ends every room.

#### D. Fly.io, smallest machine in Sydney

- **Cost:** A$0 to A$4.24 a month, inside a A$7.62 monthly allowance that needs a card on file.
- **Good:** a real Sydney server; starts in about 2 seconds with auto-stop.
- **Bad:** a Dockerfile, `fly.toml` and a card for a third platform. The Sydney advantage matters
  little for this model.

### Rejected

- **Trusting the client (TetriNET's model).** Cheap, but a modified client can send any board or
  any special.
- **A server tick loop with inputs at 20 to 60 Hz (squash's model).** Robust but more traffic, and
  gravity and locking would feel the round trip to the server. Nothing in this game needs it.
- **Adding rooms to the squash server.** Ties two unrelated repos together; a squash deploy would end
  every battle.
- **Peer-to-peer (WebRTC).** Still needs a server to meet, and no player can be trusted with the
  others' boards.

## Decision

**Option A**, Cloudflare Durable Objects on the Free plan, with **Decision 1**, chosen by Paul on
08/12/2026. If Option A ever has to be replaced, Option B with the same network model is the
fallback.

### Cost guardrails

The aim is that this game can never produce a surprise bill.

- **Stay on the Workers Free plan, with no payment method on the Cloudflare account.** The Free plan
  has hard daily limits (100,000 requests and 13,000 GB-seconds a day for Durable Objects). When a
  limit is reached, requests fail until the limits reset at 00:00 UTC; nothing is charged. The worst
  case is that the game stops working until the next day, not an invoice.
- **No AWS resources for this game.** The room server, its storage and its timers all run on
  Cloudflare, so it adds nothing to the AWS bill. The existing AWS monthly cost budget (US$5, with
  email alerts) keeps watching the Tetris high scores backend.
- **Watch it for three months.** Paul checks the Workers and Durable Objects usage in the
  Cloudflare dashboard once a month after launch. **Review this ADR on 08/03/2027**, or sooner if
  the game hits a daily limit.
- **Moving to Workers Paid (US$5, about A$7.62, a month) is a new decision.** It needs a payment
  method, so it would also need a Cloudflare usage notification and a note in this ADR before it
  happens.

## Consequences

- A new folder `server/rubble-rumble/` (Worker, room object, pure room rules with tests) and dev
  dependencies `wrangler`, the Workers types and `zod`. `npm run typecheck` and `npm test` cover it.
- Paul creates a Cloudflare account (Free plan, no card) and connects the deploy once; the Amplify
  console gets `VITE_RUBBLE_RUMBLE_URL`.
- If abuse uses up the daily Free limits, the game is down until 00:00 UTC (11 am in Sydney during
  daylight saving). The room server's rate limits and failed-join limits make that unlikely.
- The Worker and the page deploy separately. The protocol version makes a mismatch fail cleanly
  with `protocolMismatch`, and the server is deployed first when the protocol changes.
- The room server only accepts the origin `https://games.paulatkins.com.au` (and
  `http://localhost:5173` under `wrangler dev`), limits message size and rate, and limits failed
  joins per IP so room codes cannot be guessed.
- A deploy or eviction ends the rooms on that object. Rooms are short, so the client shows "room
  closed" and offers a new room; nothing is stored between rounds.
- The shared rules move Tetris onto `src/shared/blocks/` in a later change, after PR #13 merges.

## Amendment: the deploy (#23, 09/12/2026)

The Worker deploys with **Cloudflare Workers Builds** (Cloudflare's Git integration) from `main`,
not a GitHub Action: no Cloudflare API token is kept in GitHub, it needs no Actions minutes, and it
follows the site's own model (Amplify builds from `main`). Build watch paths limit redeploys to the
files the Worker is built from, because a deploy ends every open room. The catalogue lists the game
only in a build that has `VITE_RUBBLE_RUMBLE_URL`, so merging alone never lists it: Paul sets the
variable once the Worker is live. Steps: [docs/rubble-rumble-deploy.md](../rubble-rumble-deploy.md).
