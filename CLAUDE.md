# CLAUDE.md

This file is the **canonical** guide for anyone (Claude Code, opencode, Copilot, or a human)
working in this repository. [`AGENTS.md`](AGENTS.md) mirrors the principles for other tools and
`.github/copilot-instructions.md` points here. **When a convention changes, edit this file first.**

## Project Overview

Paul's Arcade: a catalogue of small browser games, live at
[games.paulatkins.com.au](https://games.paulatkins.com.au). Some games are built and served from
this repo (Tetris, Snake, a prebuilt React Tetris); others live in their own repos and hosts and are
linked from the catalogue (Pro Court Squash 3D, Neon Doom Pit, Paperclips).

The site is a static Vite multi-page build. AWS Amplify runs [`amplify.yml`](amplify.yml) on every
push to `main`: it deploys the small Amplify Gen 2 backend in [`amplify/`](amplify/) (one Lambda and
one DynamoDB table for the Tetris high scores), then builds and serves `dist/`.

- **Stack:** TypeScript (strict), Vite 8 (multi-page), HTML canvas, Vitest, Prettier; Amplify Gen 2
  (Lambda + DynamoDB) for the Tetris high scores; a Cloudflare Worker with Durable Objects
  (wrangler, zod) for the Rubble Rumble room server, deployed by Cloudflare Workers Builds from `main`
- **Runtime / package manager:** Node 24 (`.nvmrc`) / npm

## Commands

```bash
npm install          # once
npm run dev          # Vite dev server on http://localhost:5173 (catalogue, /tetris/, /snake/)
npm run dev:rubble-server # Rubble Rumble room server (wrangler dev, local) on ws://localhost:8787
npm run build        # tsc --noEmit, then vite build into dist/
npm run preview      # serve dist/ to check the production build
npm run typecheck    # tsc --noEmit for the site, then for amplify/ and server/rubble-rumble/
npm test             # vitest run (game logic + catalogue; a two-player test starts the room server locally with wrangler)
npm run format       # prettier --write .
npm run format:check # prettier --check . (CI gate)
npm run verify       # format:check + typecheck + test + build: run before every PR
```

## Architecture

- **The catalogue is data.** [`src/catalogue/games.ts`](src/catalogue/games.ts) holds `GAMES`, a
  list of the `Game` discriminated union: `LocalGame` (`kind: 'local'`, a `path` in this site) or
  `ExternalGame` (`kind: 'external'`, a `url`, an optional `note`). [`main.ts`](src/catalogue/main.ts)
  renders cards and tag filters from it with DOM APIs (no `innerHTML`). Thumbnails sit beside it in
  `src/catalogue/thumbnails/` and are imported so Vite fingerprints them.
- **One folder per local game, one Vite page each.** `tetris/` and `snake/` each have an
  `index.html`, a `styles.css`, `assets/`, and `src/` with `main.ts` as the entry.
- **One shared look.** [`src/shared/arcade.css`](src/shared/arcade.css) holds the colour and type
  tokens, the carpet and the cabinet parts (`.sign`, `.cabinet`, `.screen`, `.led`, `.btn`, `.pill`).
  Each page's `styles.css` imports it and adds layout only. A local game page starts with a
  `.topbar`: a link back to the catalogue and the game's name in a small sign.
- **Logic is pure; `main.ts` is the shell.** Each game keeps rules in DOM-free, immutable modules
  that Vitest covers (`tetris/src/grid.ts`, `tetrominoes.ts`, `scoring.ts`; `snake/src/game.ts`).
  `main.ts` owns the canvas, input, audio and the `requestAnimationFrame` loop, with a fixed tick
  driven by elapsed time and a capped frame delta.
- **Trap: adding a local game touches three places.** The game folder, its `index.html` in
  `rolldownOptions.input` in [`vite.config.ts`](vite.config.ts), and an entry in `GAMES`. Without
  the Vite entry, `npm run dev` serves the page but the production build leaves it out.
- **`public/tetris_react/` is a frozen prebuilt bundle.** Its source is not in this repo. Vite
  copies it to `dist/` untouched; Prettier ignores it. Do not edit it, with one exception: the
  hand-written "Back to the arcade" link in `index.html`, with its font links and a `<style>` block that
  follows `.pill` from `arcade.css` ([ADR 0001](docs/adr/0001-vite-typescript-multi-page.md)). Never
  touch `assets/`.
- **Tetris high scores** ([ADR 0002](docs/adr/0002-tetris-high-score-store.md)).
  [`tetris/src/datastore.ts`](tetris/src/datastore.ts) calls the `high-scores` Lambda function URL:
  `GET` returns the top 20, `POST {name, score}` submits one score. The Lambda
  ([`amplify/functions/high-scores/`](amplify/functions/high-scores/)) checks it with the shared
  rules in [`tetris/src/highScoreRules.ts`](tetris/src/highScoreRules.ts) and keeps the best score
  per name in DynamoDB. Nothing can replace or clear the table. The Amplify build passes the URL to
  Vite as `VITE_HIGH_SCORES_URL`; without it (plain `npm run dev`, tests) the table is empty and
  nothing is sent. **Never point local runs at the production URL.** To try the real thing, run
  `npx ampx sandbox` (your own AWS credentials, your own table) and put its URL in `.env.local`.
- **Rubble Rumble room server** ([ADR 0003](docs/adr/0003-block-battle-hosting-and-network-model.md)).
  [`server/rubble-rumble/`](server/rubble-rumble/) is a Cloudflare Worker with one Durable Object
  per room, named by its join code. The page opens a WebSocket to `/rooms/new` (create) or
  `/rooms/<CODE>` (join). The rules are pure and tested in `server/rubble-rumble/src/room/`; the
  Worker and `RoomObject` are thin adapters (Hibernation API, the room kept in Durable Object
  storage). The protocol (zod schemas, types inferred from them) and the join code rules live in
  [`rubble-rumble/src/protocol/`](rubble-rumble/src/protocol/), shared by page and server. Cloudflare
  Workers Builds deploys it from `main` ([deploy guide](docs/rubble-rumble-deploy.md)); **never run
  `wrangler login` or `wrangler deploy` from here**. [`serverUrl.ts`](rubble-rumble/src/lobby/serverUrl.ts)
  picks the server: `npm run dev` always uses `ws://localhost:8787`, and a production build uses
  `VITE_RUBBLE_RUMBLE_URL` (set in the Amplify console). Without it the lobby says online rooms are
  not open, and the catalogue leaves the game out. The deployed Worker accepts only the origin
  `https://games.paulatkins.com.au` (`ALLOWED_ORIGINS` in `wrangler.jsonc`); the committed
  `.dev.vars` swaps in `http://localhost:5173` under `wrangler dev`, so if another Vite server holds
  5173 and this one moves to 5174, the lobby cannot connect. The server has its own
  `tsconfig.json` (Workers types, no DOM), and `server/rubble-rumble/test/` has its own Node-typed
  `tsconfig.json` (the Workers `WebSocket` type clashes with Node's); `npm run typecheck` runs both.
- **Trap: `amplify/` needs `esbuild` and `tsx`.** Amplify bundles the Lambda with the local
  `esbuild`; without it CDK falls back to Docker, which the Amplify build does not have.
- **`overrides` in `package.json` are security patches** for packages Amplify's tools pull in. Drop
  each one once Amplify's own dependencies include the fixed version.
- **AWS set-up the build depends on** (Amplify app `dczjfe6djnjz9`, account `476906160450`,
  `ap-southeast-2`; none of it lives in this repo, so check it first when a deploy breaks):
  - Build image **Amazon Linux 2023**. Amazon Linux 2 cannot run Node 24 (`GLIBC_2.27 not found`).
  - The repo is connected through the **Amplify GitHub App**. Pushes from an old OAuth webhook are
    refused, so no build starts.
  - Service role **`amplify-jsgames-backend`**: trusts `amplify.amazonaws.com`, has only
    `AmplifyBackendDeployFullAccess`. The IAM console's "Amplify - Backend Deployment" use case
    attaches the broader `AdministratorAccess-Amplify`, so build this role with a custom trust policy.
  - The region is **CDK-bootstrapped** (stack `CDKToolkit`). A new region needs
    `npx aws-cdk@latest bootstrap aws://<account>/<region>` first, or `ampx pipeline-deploy` fails
    with `BootstrapNotDetectedError`.
  - A monthly cost budget with email alerts is the alarm for spam on the function URL.

## Key Conventions

- Strict TypeScript with `noUncheckedIndexedAccess`; no `any`, no `unknown` casts. Type browser
  globals you depend on with a minimal `declare global` rather than loosening types.
- Game rules go in pure, immutable functions with tests; DOM, canvas, audio and timers stay in
  `main.ts`. Inject randomness (`rng`/`RandomSource`) so logic tests are deterministic.
- Import assets (images, sounds) through Vite rather than hard-coding paths.
- Every `audio.play()` handles the rejected promise (autoplay policy).
- Accessibility: keyboard reachable links and buttons (real `<button>`s, not clickable icons),
  visible focus, `prefers-reduced-motion` respected on every page.
- Australian English in prose and comments; no em-dashes. Code identifiers keep their real spelling.

## Coding Principles

SOLID, DRY, conventional OOP. Use the language's power (generics, interfaces, discriminated
unions) where they buy real safety or reuse, **not as decoration**. Strong typing everywhere;
avoid `any`/`unknown` (and other escape hatches) unless fighting the type system genuinely costs
more than it's worth. **YAGNI / KISS:** no abstraction a task doesn't need; restraint over
cleverness. If something is improvable but out of scope, surface it (or file an issue) rather than
silently expanding the change.

## Framework discipline

The frameworks and dependencies here are commitments: **use them properly**. Prefer their idioms
over hand-rolling, reference the docs, and stay current with releases (Dependabot opens the PRs).

## Release Hygiene (trunk-based)

Branch off `main`; Conventional Commits (enable the template once with
`git config commit.template .gitmessage`); a `CHANGELOG.md` `[Unreleased]` bullet in the same PR
for anything a player would notice. Bump the `package.json` version and tag at release only, never
per PR. Merging to `main` deploys, so `main` must always pass `npm run verify`.

## Workflow

- **Ship a ticket:** `/ticket N` runs the JARVIS loop (issue → a Sonnet "Avenger" builds on a
  branch → PR). The project-local `.claude/skills/ticket/` hardcodes this repo's verify bar.
- **After any PR:** run `/code-review --comment` and the `uncle-bob` craftsmanship agent. Sonnet
  sub-agents auto-fix the **obvious** findings; **non-obvious** ones escalate back to JARVIS (Opus)
  to decide or ask. Iterate until green. You merge, agents don't.
