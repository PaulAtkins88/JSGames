import { checkSubmission, rankTopScores, type ScoreSubmission } from '../../../tetris/src/highScoreRules';

/** Where the high-scores endpoint keeps scores: one entry per name. */
export interface ScoreStore {
  list(): Promise<readonly ScoreSubmission[]>;
  /** Keeps the higher of the stored score and this one for the entry's name. */
  submit(entry: ScoreSubmission): Promise<void>;
}

export interface ApiRequest {
  readonly method: string;
  readonly body: string | null;
}

export interface ApiResponse {
  readonly statusCode: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** A score submission is a few dozen bytes; anything much bigger is not one. */
export const MAX_BODY_BYTES = 1024;

function json(statusCode: number, payload: object, cacheControl = 'no-store'): ApiResponse {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', 'cache-control': cacheControl },
    body: JSON.stringify(payload),
  };
}

/** The parsed body, or undefined when it is not JSON. */
function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

async function readTable(store: ScoreStore): Promise<ApiResponse> {
  const highScores = rankTopScores(await store.list());
  // A short cache keeps repeat page loads cheap; a new score shows within a few seconds.
  return json(200, { highScores }, 'public, max-age=5');
}

async function submitScore(store: ScoreStore, body: string | null): Promise<ApiResponse> {
  if (body === null || body.length === 0) {
    return json(400, { error: 'missing body' });
  }
  if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) {
    return json(413, { error: 'body too large' });
  }
  const check = checkSubmission(parseJson(body));
  if (!check.ok) {
    return json(400, { error: check.reason });
  }
  await store.submit(check.submission);
  return json(200, { saved: check.submission });
}

/** GET reads the top of the table; POST submits one score. Nothing can replace or clear the table. */
export async function handleRequest(request: ApiRequest, store: ScoreStore): Promise<ApiResponse> {
  try {
    switch (request.method) {
      case 'GET':
        return await readTable(store);
      case 'POST':
        return await submitScore(store, request.body);
      default: {
        const response = json(405, { error: 'method not allowed' });
        return { ...response, headers: { ...response.headers, allow: 'GET, POST' } };
      }
    }
  } catch (err) {
    console.error('high-scores request failed', err);
    return json(500, { error: 'internal error' });
  }
}
