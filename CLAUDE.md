# CLAUDE.md

This file is the **canonical** guide for anyone (Claude Code, opencode, Copilot, or a human)
working in this repository. [`AGENTS.md`](AGENTS.md) mirrors the principles for other tools and
`.github/copilot-instructions.md` points here. **When a convention changes, edit this file first.**

## Project Overview

Paul's Arcade: a catalogue of small browser games, live at
[games.paulatkins.com.au](https://games.paulatkins.com.au). Some games are built and served from
this repo (Tetris, Snake, a prebuilt React Tetris); others live in their own repos and hosts and are
linked from the catalogue (Pro Court Squash 3D, Neon Doom Pit, Paperclips).

The site is a static Vite multi-page build. AWS Amplify (S3 + CloudFront) runs
[`amplify.yml`](amplify.yml) on every push to `main` and serves `dist/`. There is no server of our
own: the only backend is the S3 bucket Tetris uses for its shared high score table.

- **Stack:** TypeScript (strict), Vite 8 (multi-page), HTML canvas, Vitest, Prettier
- **Runtime / package manager:** Node 24 (`.nvmrc`) / npm

## Commands

```bash
npm install          # once
npm run dev          # Vite dev server on http://localhost:5173 (catalogue, /tetris/, /snake/)
npm run build        # tsc --noEmit, then vite build into dist/
npm run preview      # serve dist/ to check the production build
npm run typecheck    # tsc --noEmit
npm test             # vitest run (game logic + catalogue)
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
  copies it to `dist/` untouched; Prettier ignores it. Do not edit it.
- **Tetris high scores** ([`tetris/src/datastore.ts`](tetris/src/datastore.ts)) read and write
  `highScores.json` in a public S3 bucket through the AWS SDK v2 CDN script and an unauthenticated
  Cognito identity. The bucket's CORS only allows the production origin, so the table fails
  (gracefully) on localhost. Never write test scores to it.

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
