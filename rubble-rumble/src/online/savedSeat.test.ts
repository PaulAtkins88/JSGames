import { describe, expect, it } from 'vitest';
import {
  SAVED_SEAT_KEY,
  clearSavedSeat,
  loadSavedSeat,
  parseSavedSeat,
  saveSeat,
  seatToResume,
  serialiseSavedSeat,
  type SeatStorage,
} from './savedSeat';

const SEAT = { roomCode: 'AB23', reconnectToken: 'abcdefghijklmnopqrstuv' };

function fakeStorage(): SeatStorage & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

const brokenStorage: SeatStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('parseSavedSeat', () => {
  it('reads what serialiseSavedSeat wrote', () => {
    expect(parseSavedSeat(serialiseSavedSeat(SEAT))).toEqual(SEAT);
  });

  it('refuses anything that is not a room code and a token', () => {
    expect(parseSavedSeat(null)).toBeNull();
    expect(parseSavedSeat('not json')).toBeNull();
    expect(parseSavedSeat('null')).toBeNull();
    expect(parseSavedSeat('{}')).toBeNull();
    expect(parseSavedSeat(JSON.stringify({ roomCode: 'ab', reconnectToken: SEAT.reconnectToken }))).toBeNull();
    expect(parseSavedSeat(JSON.stringify({ roomCode: 'AB23', reconnectToken: 'short' }))).toBeNull();
  });
});

describe('the stored seat', () => {
  it('saves, loads and clears', () => {
    const storage = fakeStorage();
    expect(loadSavedSeat(storage)).toBeNull();
    saveSeat(storage, SEAT);
    expect(storage.items.has(SAVED_SEAT_KEY)).toBe(true);
    expect(loadSavedSeat(storage)).toEqual(SEAT);
    clearSavedSeat(storage);
    expect(loadSavedSeat(storage)).toBeNull();
  });

  it('replaces the token a new welcome brings', () => {
    const storage = fakeStorage();
    saveSeat(storage, SEAT);
    saveSeat(storage, { ...SEAT, reconnectToken: 'ZYXWVUTSRQPONMLKJIHGFE' });
    expect(loadSavedSeat(storage)?.reconnectToken).toBe('ZYXWVUTSRQPONMLKJIHGFE');
  });

  it('carries on when storage refuses', () => {
    expect(loadSavedSeat(brokenStorage)).toBeNull();
    expect(() => saveSeat(brokenStorage, SEAT)).not.toThrow();
    expect(() => clearSavedSeat(brokenStorage)).not.toThrow();
  });
});

describe('seatToResume', () => {
  it('resumes the saved seat with no link, or a link to the same room', () => {
    expect(seatToResume(SEAT, null)).toEqual(SEAT);
    expect(seatToResume(SEAT, 'AB23')).toEqual(SEAT);
  });

  it('lets a link to another room win', () => {
    expect(seatToResume(SEAT, 'ZZ99')).toBeNull();
  });

  it('has nothing to resume without a saved seat', () => {
    expect(seatToResume(null, null)).toBeNull();
  });
});
