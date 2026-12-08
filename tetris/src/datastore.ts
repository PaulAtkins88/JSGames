import { checkSubmission, isHighScores } from './highScoreRules';
import type { HighScores } from './scoring';

/** The shared high score table, served by the high-scores Lambda (ADR 0002). */
export interface HighScoreStore {
  /** The table, or null when it could not be loaded. */
  getHighScores(): Promise<HighScores | null>;
  /** Submits one score. The server keeps the best score per name. Never throws. */
  saveHighScore(name: string, score: number): Promise<void>;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const REQUEST_TIMEOUT_MS = 8000;

/** Used when no endpoint is configured (dev, tests): no table, and nothing is sent anywhere. */
const offlineStore: HighScoreStore = {
  getHighScores: () => Promise.resolve(null),
  saveHighScore: () => Promise.resolve(),
};

function remoteStore(url: string, fetchFn: Fetch): HighScoreStore {
  return {
    async getHighScores() {
      try {
        const response = await fetchFn(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const body: unknown = await response.json();
        const highScores = typeof body === 'object' && body !== null && 'highScores' in body ? body.highScores : null;
        if (!isHighScores(highScores)) {
          throw new Error('unexpected high scores response');
        }
        return highScores;
      } catch (err) {
        console.error('Could not load high scores', err);
        return null;
      }
    },

    async saveHighScore(name, score) {
      const check = checkSubmission({ name, score });
      if (!check.ok) {
        console.error(`High score not saved: ${check.reason}`);
        return;
      }
      try {
        const response = await fetchFn(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(check.submission),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
      } catch (err) {
        console.error('Could not save high score', err);
      }
    },
  };
}

/** A store for the endpoint at `url`, or one that does nothing when `url` is empty or missing. */
export function createHighScoreStore(
  url: string | undefined,
  fetchFn: Fetch = (input, init) => fetch(input, init),
): HighScoreStore {
  return url ? remoteStore(url, fetchFn) : offlineStore;
}

// The Amplify build sets VITE_HIGH_SCORES_URL from the backend's outputs. Dev servers leave it unset
// unless .env.local points at a personal sandbox, so local games never reach the production table.
const store = createHighScoreStore(import.meta.env.VITE_HIGH_SCORES_URL);

export const getHighScores = (): Promise<HighScores | null> => store.getHighScores();
export const saveHighScore = (name: string, score: number): Promise<void> => store.saveHighScore(name, score);
