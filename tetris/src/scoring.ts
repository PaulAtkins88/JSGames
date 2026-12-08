/** Player name to best score, as the high scores endpoint returns it. */
export type HighScores = Readonly<Record<string, number>>;

export const BASE_DROP_INTERVAL_MS = 1000;
export const MIN_DROP_INTERVAL_MS = 100;
/** Milliseconds shaved off the drop interval per point. */
export const SPEED_FACTOR = 0.2;

/** 50, 100, 200, 400 for 1 to 4 lines cleared at once. */
export function scoreForLines(linesCleared: number): number {
  return linesCleared <= 0 ? 0 : 50 * 2 ** (linesCleared - 1);
}

/** Milliseconds between automatic drops: speeds up with score, never faster than the floor. */
export function dropIntervalMs(score: number): number {
  return Math.max(MIN_DROP_INTERVAL_MS, BASE_DROP_INTERVAL_MS - score * SPEED_FACTOR);
}

/** The highest score in the table, or 0 when the table is missing or empty. */
export function topScore(highScores: HighScores | null): number {
  return Math.max(0, ...Object.values(highScores ?? {}));
}
