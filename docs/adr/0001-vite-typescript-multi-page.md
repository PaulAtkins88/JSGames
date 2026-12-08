# ADR 0001: Vite and TypeScript multi-page site

- **Status:** Accepted
- **Date:** 08/12/2026

## Context

The site started in December 2023 as hand-written HTML and JavaScript files with no build step.
Amplify served the repo root as is. That had three costs: no type checking or tests, so bugs
shipped (Snake threw on load, Tetris froze on Restart); every file in the repo was public,
including any docs or config added later; and the React Tetris was committed as a build with no
source. We want to modernise the games and grow the catalogue, which includes linking games that
live in other repos.

## Options considered

- **Keep no-build static files.** Smallest change. No types, no tests, and docs and config files
  would be served from the live site.
- **Vite multi-page app in TypeScript.** One `index.html` per page, plain TypeScript and canvas,
  built to `dist/`. Matches the stack of Paul's newer games (squash, Neon Doom Pit).
- **A framework app (React, Next).** A router and component model the games do not need; the
  games are canvas loops, not component trees.

## Decision

A Vite multi-page app in strict TypeScript, tested with Vitest and formatted with Prettier.
Amplify runs `npm ci && npm run build` and serves `dist/`. Games keep their rules in pure modules
and their DOM in a thin `main.ts`. The prebuilt React Tetris stays in `public/` untouched until
its source is found or it is rebuilt.

**Amendment, 08/12/2026 (issue #8):** one exception. Its `index.html` wrapper carries a hand-written
link back to the catalogue with its own `<style>` block and font links. The built files in `assets/` stay untouched.

## Consequences

- Types and unit tests now guard the game rules, and CI runs the same `npm run verify` as a developer.
- Only built output is public; repo docs are no longer served.
- A deploy now needs Node 24 in the Amplify build image (`amplify.yml` installs it with nvm).
- Adding a local game means adding its page to `vite.config.ts` as well as the catalogue.
- The Tetris high score table still uses the AWS SDK v2 script and a public-write S3 object. That
  is out of scope here and needs its own decision.
