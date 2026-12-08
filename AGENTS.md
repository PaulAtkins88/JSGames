# Agents Guide: JSGames (Paul's Arcade)

Vendor-neutral guide for AI coding tools (opencode, Copilot, …) and contributors.
**The canonical, fuller guide is [`CLAUDE.md`](CLAUDE.md)**: read it for commands, architecture,
and repo-specific traps. This file mirrors the principles and golden paths; the domain glossary
is in [`CONTEXT.md`](CONTEXT.md).

## Engineering Principles

Apply in this order of precedence:

- **SOLID**: single-responsibility modules; depend on abstractions.
- **DRY**: reuse existing helpers and patterns before writing new ones; extract shared logic when a
  second consumer appears, not before.
- **Conventional OOP**: clear responsibilities; data-driven dispatch over sprawling conditionals.
- **Use the language's strengths**: generics, interfaces, discriminated unions, where they buy
  real safety or reuse, not as decoration. Strong typing; avoid `any`/`unknown`.
- **YAGNI / KISS**: build what the issue needs now; no abstraction or config surface for its own sake.
- **Surface improvements**: raise or file out-of-scope issues rather than silently expanding the change.

## Golden Paths

**Link an externally hosted game.** Add a thumbnail (a 640 by 480 px PNG of the game itself; the
cabinet screen is 4:3 and crops anything else) to
`src/catalogue/thumbnails/`, import it in `src/catalogue/games.ts`, and add a
`kind: 'external'` entry to `GAMES` with an `https://` `url`. Add a `note` if the host is slow to
wake. Add a `CHANGELOG.md` bullet.

**Add a game hosted here.** Create `<game>/index.html`, `<game>/styles.css` and `<game>/src/main.ts`;
put the rules in a pure `<game>/src/game.ts` with a `game.test.ts`. Start `styles.css` with
`@import '../src/shared/arcade.css';` and build the page from its parts (`.topbar`, `.cabinet`,
`.screen`, `.led`, `.btn`), as Snake does. Then (the trap) add
`<game>/index.html` to `rolldownOptions.input` in `vite.config.ts`, add `<game>/src` to `include`
in `tsconfig.json`, and add a `kind: 'local'` entry to `GAMES`.

**Fix a game bug.** Reproduce it in a test against the pure logic module first, fix it there, then
play the game in `npm run dev` to check the shell (canvas, input, audio).

## Verify before opening a PR

`npm run verify` (format:check, typecheck, vitest, build), then play the changed game in
`npm run dev`. For Rubble Rumble's online lobby, also run the local room server with
`npm run dev:rubble-server` and use two tabs.

## Release & workflow

Trunk-based release model; Conventional Commits; a CHANGELOG `[Unreleased]` bullet per
user-facing PR. After a PR, run `/code-review --comment` and the `uncle-bob` agent; fix the obvious
findings, escalate the rest to the orchestrator. Details in [`CLAUDE.md`](CLAUDE.md).
