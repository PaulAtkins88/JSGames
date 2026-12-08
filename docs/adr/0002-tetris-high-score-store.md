# ADR 0002: Tetris high score store

- **Status:** Accepted
- **Date:** 08/12/2026

## Context

Tetris keeps one shared high score table. Today
[`tetris/src/datastore.ts`](../../tetris/src/datastore.ts) does this in the browser:

1. `tetris/index.html` loads the AWS SDK for JavaScript v2 from a CDN script tag. v2 has reached
   end of support.
2. The SDK gets unauthenticated credentials from the Cognito identity pool
   `ap-southeast-2:8ea26655-f662-4e06-8a59-caf42ed6ed69`.
3. It reads `highScores.json` from the S3 bucket `atkins-tetris-game`, adds the new score in the
   browser, and writes the whole object back with `putObject`.

Any visitor holds credentials that can write that object. So anyone can overwrite or wipe the
whole table, and the store accepts any score for any name. Two players who finish at the same time
also race: the last `putObject` wins and the other score is lost.

What we need:

- The browser can read the table and **submit one score**. It cannot write the table.
- A server checks each score (name length and characters, a whole number in a sane range) and
  keeps the best score per name.
- No AWS SDK, no Cognito and no credentials in the browser.
- Cost stays close to zero: this is a hobby site with low traffic.
- `getHighScores` and the save call keep their shapes, so `tetris/src/main.ts` barely changes.

A server cannot prove a score was earned. A person who reads the network calls can still post a
made-up score. Stopping that would need the server to replay the game, which is out of scope. This
change stops the wipe and the overwrite, and bounds what a fake score can look like.

## Options considered

Prices are in AUD at about A$1.50 per US$1 (rounded; quotes in early December 2026 ranged from
about 1.40 to 1.52). Traffic assumed: a few hundred games and a few dozen saved scores a month.

### Option A: a small Node service on Render, with Turso

A new `server/` in this repo: one Node HTTP service with `GET /scores` and `POST /scores`, deployed
as a Free web service on Render (Singapore) from a `render.yaml`, storing scores in a new Turso
(libSQL) database. This copies the stack of Pro Court Squash 3D (its ADR 0001 and ADR 0003).

- **Cost:** A$0. Render Free web service and Turso Free plan (100 databases, 5 GB, 500 million
  rows read and 10 million rows written a month).
- **Good:** no AWS at all; the same tools and patterns as the squash game; plain SQL
  (`INSERT ... ON CONFLICT DO UPDATE SET score = max(score, excluded.score)`).
- **Bad:**
  - A Free service sleeps after 15 minutes with no traffic and takes **about a minute** to wake.
    Most visits to Tetris would be the first in 15 minutes, so the table and the "best" score
    would often load late or time out.
  - Singapore adds about 100 ms each way from Australia (small, but slower than Sydney).
  - The workspace has 750 Free instance hours a month, **shared with the squash game server**. If
    both stay awake a lot, they can run out.
  - A second platform to deploy and watch for this site, plus a Turso token to keep secret.
  - The upgrade that removes the sleep (Render Starter) costs about **A$10.50 a month**.

### Option B: AWS Lambda and DynamoDB, deployed by Amplify (recommended)

An Amplify Gen 2 backend in this repo (`amplify/`): one Lambda function (Node 24) with a Lambda
function URL, and one DynamoDB table (on-demand) in Sydney. The existing Amplify build deploys it on
each push to `main` (`npx ampx pipeline-deploy` in a new `backend` phase of `amplify.yml`) and puts
the function's URL into the front end build.

- **Cost:** about A$0 a month. Lambda's always-free tier is 1 million requests and 400,000 GB-seconds
  a month. Function URLs add no charge. DynamoDB on-demand costs well under a cent at this traffic,
  and storage is inside the 25 GB free allowance. The backend deploy adds about 2 to 4 build minutes
  to each push (Amplify bills build minutes at about US$0.01, so about **A$0.03 to A$0.06 a push**).
- **Good:**
  - Sydney region, and a cold start is well under a second, not a minute.
  - The same AWS account and the same deploy as the site. Infrastructure is code in the repo.
  - Lets us delete the Cognito identity pool and the public write on the S3 bucket.
  - DynamoDB's conditional update keeps the best score per name with no race.
- **Bad:**
  - Adds the Amplify Gen 2 tooling (`@aws-amplify/backend`, `@aws-amplify/backend-cli`,
    `aws-cdk-lib`) as dev dependencies. `npm ci` gets slower.
  - The Amplify service role needs new permissions, and Paul does that once in the console.
  - Running the real backend locally needs Paul's AWS credentials (`npx ampx sandbox`). Tests mock
    the store, and `npm run dev` uses a local store, so no test score reaches production.

### Rejected

- **Keep S3 and tighten the IAM policy.** Any credential the browser holds can be used outside the
  game, so a browser that can append can also overwrite. The table needs a server in front.
- **Add a route to the squash game server.** It would tie two unrelated repos together, and a
  squash deploy would take Tetris scores down with it.
- **Turso straight from the browser.** The browser would hold a write token, which is the same
  problem as today.
- **A new vendor (Supabase, Firebase).** A third platform for one table.

## Decision

**Option B**, chosen by Paul on 08/12/2026: an Amplify Gen 2 backend with one Lambda function URL
and one DynamoDB table in Sydney, deployed by the Amplify build.

- `amplify/backend.ts` defines the table (partition key `name`, on-demand, point-in-time recovery
  on, kept if the stack is deleted), the function URL (no auth, CORS for
  `https://games.paulatkins.com.au` only) and an output `custom.highScoresUrl`. The Lambda may only
  `Scan` and `UpdateItem` that table.
- `amplify/functions/high-scores/` holds the handler. `GET` returns the top 20 as
  `{ "highScores": { name: score } }`. `POST {"name", "score"}` checks the submission and stores it
  with a conditional update that only ever raises a name's score. Every other method gets 405.
- `tetris/src/highScoreRules.ts` holds the rules both sides use: a name of 1 to 20 letters, digits,
  spaces, dots, apostrophes, hyphens or underscores; a whole score from 50 to 1,000,000 that is a
  multiple of 50 (every line clear scores a multiple of 50).
- `amplify.yml` gains a `backend` phase (`npx ampx pipeline-deploy`), and the front end build
  writes the URL from `amplify_outputs.json` into `VITE_HIGH_SCORES_URL`.
- `tetris/src/datastore.ts` keeps `getHighScores()` and replaces `saveHighScores(table)` with
  `saveHighScore(name, score)`. With no URL set (plain `npm run dev`, tests) it has no table and
  sends nothing, so local play never reaches production.

## Consequences

- Nobody can overwrite or clear the table. The worst a visitor can do is add made-up but plausible
  scores under made-up names. A bad entry is removed in the DynamoDB console, and point-in-time
  recovery can roll the table back up to 35 days.
- The browser no longer loads the AWS SDK v2 or uses Cognito. The identity pool, its
  unauthenticated role and the public write on `atkins-tetris-game` can be removed once the new
  table holds the old scores (Paul does this in the console; the steps are in the pull request).
- The function URL has no rate limit. Heavy spam would cost about US$0.20 per million requests
  beyond the free tier, plus DynamoDB writes. An AWS Budgets alert catches that. If it ever
  happens, add reserved concurrency or put the URL behind CloudFront with AWS WAF.
- The Amplify build deploys the backend on every push to `main`, which adds a few minutes. The
  Amplify service role needs `AmplifyBackendDeployFullAccess`.
- `npm ci` installs much more (Amplify, AWS CDK, esbuild, tsx: about 1 GB of `node_modules`).
  `esbuild` must stay a dev dependency: without it CDK tries to bundle the Lambda in Docker.
- `npm run typecheck` also checks `amplify/`, and Vitest runs the handler tests.
- Running the real backend locally needs Paul's AWS credentials: `npx ampx sandbox` makes a
  personal stack and table, which is deleted with the sandbox.
