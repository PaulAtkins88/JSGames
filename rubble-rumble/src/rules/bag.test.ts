import { describe, expect, it } from 'vitest';
import { TETROMINO_NAMES } from '../../../src/shared/blocks/tetrominoes';
import { bagAt, createRandom, pieceAt, shuffle } from './bag';

const SEED = 12345;
const firstPieces = (seed: number, count: number) => Array.from({ length: count }, (_, i) => pieceAt(seed, i));

describe('pieceAt', () => {
  it('gives the same sequence for the same seed', () => {
    expect(firstPieces(SEED, 70)).toEqual(firstPieces(SEED, 70));
  });

  it('keeps a fixed sequence, so the browser and the server cannot drift apart', () => {
    // The page and the room server deploy separately: changing these values is a protocol change.
    expect(firstPieces(0, 14).join('')).toBe('JZTSOILZLSITJO');
    expect(firstPieces(SEED, 14).join('')).toBe('ZILJTOSZOISLJT');
  });

  it('gives different sequences for different seeds', () => {
    expect(firstPieces(1, 70)).not.toEqual(firstPieces(2, 70));
  });

  it('agrees with bagAt', () => {
    for (let index = 0; index < 70; index++) {
      expect(pieceAt(SEED, index)).toBe(bagAt(SEED, Math.floor(index / 7))[index % 7]);
    }
  });

  it('throws for a negative or non-integer index', () => {
    expect(() => pieceAt(SEED, -1)).toThrow(RangeError);
    expect(() => pieceAt(SEED, 1.5)).toThrow(RangeError);
    expect(() => pieceAt(SEED, Number.NaN)).toThrow(RangeError);
  });
});

describe('bagAt', () => {
  it('holds each tetromino exactly once in each of the first 10 bags', () => {
    for (let bag = 0; bag < 10; bag++) {
      expect([...bagAt(SEED, bag)].sort()).toEqual([...TETROMINO_NAMES].sort());
    }
  });
});

describe('shuffle', () => {
  it('returns a permutation and does not mutate its input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const result = shuffle(input, createRandom(SEED));
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...result].sort()).toEqual(input);
  });
});

describe('createRandom', () => {
  it('stays in [0, 1) and repeats for the same seed', () => {
    const random = createRandom(SEED);
    const values = Array.from({ length: 1000 }, () => random());
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    const again = createRandom(SEED);
    expect(Array.from({ length: 1000 }, () => again())).toEqual(values);
  });
});
