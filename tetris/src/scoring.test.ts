import { describe, expect, it } from 'vitest';
import { BASE_DROP_INTERVAL_MS, MIN_DROP_INTERVAL_MS, dropIntervalMs, scoreForLines, topScore } from './scoring';

describe('scoreForLines', () => {
  it('doubles for each extra line cleared at once', () => {
    expect([1, 2, 3, 4].map(scoreForLines)).toEqual([50, 100, 200, 400]);
  });

  it('scores nothing when no lines are cleared', () => {
    expect(scoreForLines(0)).toBe(0);
  });
});

describe('dropIntervalMs', () => {
  it('starts at the base interval', () => {
    expect(dropIntervalMs(0)).toBe(BASE_DROP_INTERVAL_MS);
  });

  it('gets faster as the score rises', () => {
    expect(dropIntervalMs(1000)).toBeLessThan(dropIntervalMs(500));
  });

  it('never drops below the floor', () => {
    expect(dropIntervalMs(1_000_000)).toBe(MIN_DROP_INTERVAL_MS);
  });
});

describe('topScore', () => {
  it('returns the highest score', () => {
    expect(topScore({ ann: 100, bob: 450, cy: 20 })).toBe(450);
  });

  it('returns 0 for a missing or empty table', () => {
    expect(topScore(null)).toBe(0);
    expect(topScore({})).toBe(0);
  });
});
