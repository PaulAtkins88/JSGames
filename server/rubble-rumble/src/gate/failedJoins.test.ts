import { describe, expect, it } from 'vitest';
import {
  FAILED_JOIN_WINDOW_MS,
  MAX_FAILED_JOINS,
  isExhausted,
  noFailedJoins,
  recordFailedJoin,
  type FailedJoins,
} from './failedJoins';

const fail = (state: FailedJoins, times: number, now: number): FailedJoins =>
  Array.from({ length: times }).reduce<FailedJoins>((current) => recordFailedJoin(current, now), state);

describe('failed joins', () => {
  it('is not exhausted before any failure', () => {
    expect(isExhausted(noFailedJoins, 0)).toBe(false);
  });

  it('is exhausted at 20 failures and not before', () => {
    expect(isExhausted(fail(noFailedJoins, MAX_FAILED_JOINS - 1, 1_000), 1_000)).toBe(false);
    expect(isExhausted(fail(noFailedJoins, MAX_FAILED_JOINS, 1_000), 1_000)).toBe(true);
  });

  it('runs the window from the first failure, not the latest', () => {
    const first = recordFailedJoin(noFailedJoins, 1_000);
    const later = fail(first, MAX_FAILED_JOINS - 1, 1_000 + FAILED_JOIN_WINDOW_MS - 1);
    expect(isExhausted(later, 1_000 + FAILED_JOIN_WINDOW_MS - 1)).toBe(true);
    expect(isExhausted(later, 1_000 + FAILED_JOIN_WINDOW_MS)).toBe(false);
  });

  it('starts a fresh window after the old one ends', () => {
    const spent = fail(noFailedJoins, MAX_FAILED_JOINS, 0);
    const again = recordFailedJoin(spent, FAILED_JOIN_WINDOW_MS);
    expect(again).toEqual({ startedAt: FAILED_JOIN_WINDOW_MS, failures: 1 });
    expect(isExhausted(again, FAILED_JOIN_WINDOW_MS)).toBe(false);
  });
});
