import { scoreForLines, type HighScores } from './scoring';

// Rules for the shared high score table. The browser and the high-scores Lambda
// (amplify/functions/high-scores) both use them, so they must stay DOM-free and Node-free.

export const MAX_NAME_LENGTH = 20;
/** Far above any real game: the drop speed bottoms out at 4,500 points. */
export const MAX_SCORE = 1_000_000;
/** Every score is a sum of line-clear scores, so it is a whole multiple of the one-line score. */
export const SCORE_STEP = scoreForLines(1);
/** How many entries the table shows. */
export const TABLE_SIZE = 20;

/** Letters and digits in any script, with single spaces, dots, apostrophes, hyphens and underscores between. */
const NAME_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{N} .'_-]*[\p{L}\p{N}.])?$/u;

export interface ScoreSubmission {
  readonly name: string;
  readonly score: number;
}

export type SubmissionCheck =
  { readonly ok: true; readonly submission: ScoreSubmission } | { readonly ok: false; readonly reason: string };

/** Trims, joins runs of whitespace into one space, and puts the name in Unicode NFC form. */
export function normaliseName(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

function nameProblem(name: string): string | null {
  const length = [...name].length;
  if (length === 0) {
    return 'name is empty';
  }
  if (length > MAX_NAME_LENGTH) {
    return `name is longer than ${MAX_NAME_LENGTH} characters`;
  }
  return NAME_PATTERN.test(name) ? null : 'name has characters that are not allowed';
}

function scoreProblem(score: number): string | null {
  if (!Number.isSafeInteger(score) || score < SCORE_STEP || score > MAX_SCORE) {
    return `score must be a whole number from ${SCORE_STEP} to ${MAX_SCORE}`;
  }
  return score % SCORE_STEP === 0 ? null : `score must be a multiple of ${SCORE_STEP}`;
}

/** Checks untrusted input (for example a parsed request body) and returns a clean submission. */
export function checkSubmission(input: unknown): SubmissionCheck {
  if (typeof input !== 'object' || input === null || !('name' in input) || !('score' in input)) {
    return { ok: false, reason: 'expected an object with a name and a score' };
  }
  const { name: rawName, score } = input;
  if (typeof rawName !== 'string' || typeof score !== 'number') {
    return { ok: false, reason: 'name must be a string and score a number' };
  }
  const name = normaliseName(rawName);
  const problem = nameProblem(name) ?? scoreProblem(score);
  return problem ? { ok: false, reason: problem } : { ok: true, submission: { name, score } };
}

/** The best `size` entries, highest first, as a name-to-score table. */
export function rankTopScores(entries: readonly ScoreSubmission[], size: number = TABLE_SIZE): HighScores {
  const ranked = [...entries].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, size);
  return Object.fromEntries(ranked.map(({ name, score }) => [name, score]));
}

/** True when `score` would get onto the table: a valid score that fills a free place or beats the lowest entry. */
export function earnsPlace(score: number, highScores: HighScores, size: number = TABLE_SIZE): boolean {
  if (scoreProblem(score) !== null) {
    return false;
  }
  const scores = Object.values(highScores);
  return scores.length < size || score > Math.min(...scores);
}

/** True when `value` is a name-to-score table, as the high scores endpoint returns. */
export function isHighScores(value: unknown): value is HighScores {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((score) => typeof score === 'number' && Number.isFinite(score))
  );
}
