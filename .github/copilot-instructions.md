# Copilot instructions: JSGames

The canonical engineering guide for this repo is **[`CLAUDE.md`](../CLAUDE.md)**, with a
vendor-neutral mirror in **[`AGENTS.md`](../AGENTS.md)** and the domain glossary in
**[`CONTEXT.md`](../CONTEXT.md)**. Read those first.

TL;DR:

- Static Vite 8 multi-page site in strict TypeScript, deployed by AWS Amplify from `main`.
- Catalogue entries live in `src/catalogue/games.ts`; a new local game also needs a `vite.config.ts` input.
- SOLID / DRY / conventional OOP; strong typing, avoid `any`/`unknown`; YAGNI / KISS.
- Verify: `npm run verify` (format:check, typecheck, vitest, build).
- Trunk-based; Conventional Commits; a CHANGELOG `[Unreleased]` bullet per PR.
