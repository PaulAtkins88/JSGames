import { describe, expect, it } from 'vitest';
import { nextAim } from './aim';

describe('nextAim', () => {
  it('takes the next seat in the round', () => {
    expect(nextAim([1, 2, 3], 1, 1)).toBe(2);
  });

  it('wraps 6 to 1', () => {
    expect(nextAim([1, 6], 6, 6)).toBe(1);
  });

  it('skips self', () => {
    expect(nextAim([1, 2, 3], 2, 3)).toBe(1);
    expect(nextAim([1, 2], 1, 2)).toBe(1);
  });

  it('skips seats that are not in the round', () => {
    expect(nextAim([1, 5], 1, 1)).toBe(5);
    expect(nextAim([2, 4], 2, 2)).toBe(4);
  });

  it('moves on from a seat that is no longer in the round', () => {
    expect(nextAim([1, 3, 4], 2, 1)).toBe(3);
  });

  it('is null when nobody else is in the round', () => {
    expect(nextAim([3], 3, 3)).toBeNull();
    expect(nextAim([], 1, 1)).toBeNull();
  });
});
