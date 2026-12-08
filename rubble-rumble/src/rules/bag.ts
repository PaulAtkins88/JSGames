import { TETROMINO_NAMES, type TetrominoName } from '../../../src/shared/blocks/tetrominoes';

/** Small seeded PRNG (mulberry32) returning floats in [0, 1). The closure's state is private. */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates on a copy. */
export function shuffle<T>(items: readonly T[], random: () => number): readonly T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = result[i];
    const b = result[j];
    if (a === undefined || b === undefined) {
      throw new RangeError('shuffle index out of range');
    }
    result[i] = b;
    result[j] = a;
  }
  return result;
}

/** One 7-bag. Seeded from the round seed and the bag number, so any bag is computable on its own. */
export function bagAt(seed: number, bagIndex: number): readonly TetrominoName[] {
  const bagSeed = (seed ^ Math.imul(bagIndex + 1, 0x9e3779b9)) >>> 0;
  return shuffle(TETROMINO_NAMES, createRandom(bagSeed));
}

/**
 * The nth tetromino of a round. Every player in the round gets the same sequence from the same seed.
 * The seed is used as a 32-bit unsigned integer, so the server should draw it from 0 to 2^32 - 1.
 */
export function pieceAt(seed: number, pieceIndex: number): TetrominoName {
  if (!Number.isInteger(pieceIndex) || pieceIndex < 0) {
    throw new RangeError(`pieceIndex must be a non-negative integer, got ${pieceIndex}`);
  }
  const name = bagAt(seed, Math.floor(pieceIndex / TETROMINO_NAMES.length))[pieceIndex % TETROMINO_NAMES.length];
  if (name === undefined) {
    throw new RangeError(`no tetromino at index ${pieceIndex}`);
  }
  return name;
}
