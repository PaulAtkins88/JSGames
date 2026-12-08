import { describe, expect, it } from 'vitest';
import { drawRoomCode, isRoomCode, normaliseRoomCode, ROOM_CODE_ALPHABET } from './roomCode';

describe('ROOM_CODE_ALPHABET', () => {
  it('has 32 characters and leaves out the ones that are easy to misread', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(32);
    for (const misread of ['0', 'O', '1', 'I']) {
      expect(ROOM_CODE_ALPHABET).not.toContain(misread);
    }
  });
});

describe('isRoomCode', () => {
  it('accepts 4 characters from the alphabet', () => {
    expect(isRoomCode('AB2Z')).toBe(true);
  });

  it.each(['ABC', 'ABCDE', 'ab2z', 'AB0Z', 'ABOZ', 'AB1Z', 'ABIZ', 'AB Z', ''])('rejects %j', (text) => {
    expect(isRoomCode(text)).toBe(false);
  });
});

describe('normaliseRoomCode', () => {
  it('trims and upper-cases a typed code', () => {
    expect(normaliseRoomCode('  ab2z ')).toBe('AB2Z');
  });

  it('returns null for text that cannot be a code', () => {
    expect(normaliseRoomCode('ab0z')).toBeNull();
    expect(normaliseRoomCode('')).toBeNull();
  });
});

describe('drawRoomCode', () => {
  it('maps each byte onto the alphabet', () => {
    expect(drawRoomCode(() => Uint8Array.of(0, 31, 32, 255))).toBe('A9A9');
  });

  it('asks for exactly 4 bytes and always gives a valid code', () => {
    const counts: number[] = [];
    const code = drawRoomCode((count) => {
      counts.push(count);
      return crypto.getRandomValues(new Uint8Array(count));
    });
    expect(counts).toEqual([4]);
    expect(isRoomCode(code)).toBe(true);
  });
});
