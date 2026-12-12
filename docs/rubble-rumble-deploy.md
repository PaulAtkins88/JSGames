# Deploying the Rubble Rumble room server

The room server ([`server/rubble-rumble/`](../server/rubble-rumble/), ADR 0003) runs on Cloudflare
Workers with Durable Objects. **Cloudflare Workers Builds** (Cloudflare's Git integration) deploys
it from `main`. The page stays on Amplify and finds the server through the Vite build variable
`VITE_RUBBLE_RUMBLE_URL`.

Nobody runs `wrangler login` or `wrangler deploy` by hand, and no API token is kept in GitHub.

## Why Workers Builds, not a GitHub Action

- **No token to keep.** A GitHub Action needs a Cloudflare API token in a repository secret, which
  can leak, expire and needs rotating. Workers Builds makes and holds its own token inside Cloudflare.
- **The same shape as the site.** Amplify builds the site from `main` on every push; Cloudflare does
  the same for the Worker. Nothing new in `.github/workflows/`, and no Actions minutes.
- **Free.** The Free plan has 3,000 build minutes a month and one build at a time.

The cost: a deploy does not wait for CI. `main` must always pass `npm run verify` anyway, so that
is no new risk.

## One-off set-up (Paul)

### 1. Cloudflare account

1. Sign up at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up) on the **Free plan**.
2. **Do not add a payment method** (ADR 0003 cost guardrails). Skip any upgrade or trial offer.
3. Open **Workers & Pages** once and pick the `workers.dev` subdomain when asked. The room server
   will be at `https://rubble-rumble.<subdomain>.workers.dev`.

### 2. Connect the deploy

1. **Workers & Pages** > **Create application** > **GitHub** > authorise the Cloudflare GitHub app
   for `PaulAtkins88/JSGames` only > pick the repository > **Configure your project**.
2. Set up the project:

   | Setting               | Value                                                   |
   | --------------------- | ------------------------------------------------------- |
   | Project / Worker name | `rubble-rumble` (must match `name` in `wrangler.jsonc`) |
   | Production branch     | `main`                                                  |
   | Root directory        | `server/rubble-rumble`                                  |
   | Build command         | `cd ../.. && npm ci`                                    |
   | Deploy command        | `npx wrangler deploy`                                   |
   | Build variables       | `SKIP_DEPENDENCY_INSTALL` = `1`, `NODE_VERSION` = `24`  |
   | API token             | leave the default (Cloudflare makes one for this build) |

   The root directory holds `wrangler.jsonc`, but `package.json` and the shared rules sit at the
   top of the repository, so the build command installs from there and `npx` finds that `wrangler`.

3. **Settings** > **Build** > **Build watch paths**: include only the files the Worker is built
   from (paths from the top of the repository), so a page-only push does not redeploy it. A deploy
   ends every open room.

   ```text
   server/rubble-rumble/*
   rubble-rumble/src/protocol/*
   rubble-rumble/src/rules/*
   src/shared/blocks/*
   package.json
   package-lock.json
   ```

4. **Settings** > **Build** > **Branch control**: untick **Enable Preview Builds**, so only `main`
   deploys.
5. **Save and Deploy**. When the build is green, note the Worker's URL from its overview page.
6. Check the watch paths once: a later push that only changes the catalogue should start no Worker
   build, and one that changes `rubble-rumble/src/rules/` should.

### 3. Tell the site where the server is

1. Amplify console > app `dczjfe6djnjz9` > **Hosting** > **Environment variables** > add
   `VITE_RUBBLE_RUMBLE_URL` = `wss://rubble-rumble.<subdomain>.workers.dev` (the Worker URL, no
   path; the page also accepts it as `https://`).
2. Redeploy `main` in Amplify (or push to it). From that build on, the catalogue lists Rubble Rumble
   and its lobby opens rooms.

## How the pieces keep each other safe

- **Origins.** The deployed Worker accepts a WebSocket only from `https://games.paulatkins.com.au`
  (`ALLOWED_ORIGINS` in `wrangler.jsonc`) and answers 403 to anything else. `wrangler dev` reads
  the committed `.dev.vars` instead, which allows only `http://localhost:5173`; `wrangler deploy`
  ignores that file. `server/rubble-rumble/test/origins.test.ts` checks both.
- **Local runs never reach production.** `npm run dev` always uses `ws://localhost:8787`, even if a
  `.env` file sets `VITE_RUBBLE_RUMBLE_URL` ([`serverUrl.ts`](../rubble-rumble/src/lobby/serverUrl.ts)).
- **No server, no listing.** A production build without `VITE_RUBBLE_RUMBLE_URL` leaves Rubble
  Rumble out of the catalogue, and its page (if opened directly) plays solo and says online rooms
  are not open yet. So merging alone never lists the game; set the variable once the Worker is live.
- **Protocol changes.** The Worker and the page deploy separately and race. A mismatch fails cleanly
  with `protocolMismatch`; a change that bumps `PROTOCOL_VERSION` should reach the Worker first.

## Checking it

After the first Amplify build with the variable:

1. The live catalogue lists Rubble Rumble. Two people on different networks (say, home wi-fi and a
   phone on mobile data) create and join one room and finish a round.
2. Another origin is refused (expect `403`):

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -H 'Upgrade: websocket' -H 'Origin: https://example.com' https://rubble-rumble.<subdomain>.workers.dev/rooms/new
   ```

Then, from time to time:

- Workers & Pages > `rubble-rumble` > **Deployments** shows each build from `main`.
- Once a month for three months, check Workers and Durable Objects usage (ADR 0003, review on
  08/03/2027).

## Per-IP limits (`IpGate`)

The Worker asks one `IpGate` Durable Object per client IP (`CF-Connecting-IP`, or `local` under
`wrangler dev`) before it opens any room route. The `v2` migration in `wrangler.jsonc` adds the
class (`new_sqlite_classes`, which the Free plan needs); the `v1` migration stays as it is, and
Workers Builds applies `v2` on the next deploy from `main` with no manual step.

- **Connections:** a token bucket, 10 a minute refill, burst 20, for every upgrade to `/rooms/new`
  or `/rooms/<CODE>`.
- **Failed joins:** 20 per 10-minute window from the first failure. A join to a code with no room
  counts one. While an IP has used them all, every join from it is refused (creating a room still works).
  The gate keeps these counts in memory, so an IP that goes quiet long enough for the gate to be
  evicted starts afresh sooner than the 10 minutes.
- A refused upgrade gets a real WebSocket that sends `error rateLimited` and closes (code 1008), so
  the page can show why.
- State is in memory only. If Cloudflare evicts a gate, that IP simply gets a fresh budget. That
  keeps the cost to one RPC per upgrade plus one per failed join, with no storage writes.
