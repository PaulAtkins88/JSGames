import { describe, expect, it } from 'vitest';
import { isAllowedOrigin } from './origin';

const ALLOWED = 'https://games.paulatkins.com.au, http://localhost:5173';

describe('isAllowedOrigin', () => {
  it('allows each listed origin', () => {
    expect(isAllowedOrigin('https://games.paulatkins.com.au', ALLOWED)).toBe(true);
    expect(isAllowedOrigin('http://localhost:5173', ALLOWED)).toBe(true);
  });

  it('refuses any other origin', () => {
    expect(isAllowedOrigin('http://localhost:5174', ALLOWED)).toBe(false);
    expect(isAllowedOrigin('https://games.paulatkins.com.au.evil.example', ALLOWED)).toBe(false);
  });

  it('refuses a missing origin', () => {
    expect(isAllowedOrigin(null, ALLOWED)).toBe(false);
  });

  it('refuses everything when nothing is allowed', () => {
    expect(isAllowedOrigin('', '')).toBe(false);
    expect(isAllowedOrigin('', ' , ')).toBe(false);
  });
});
