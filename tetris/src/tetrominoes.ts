/** A tetromino footprint: 1 marks a filled square, 0 an empty one. */
export type Shape = readonly (readonly (0 | 1)[])[];

export const TETROMINO_NAMES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'] as const;
export type TetrominoName = (typeof TETROMINO_NAMES)[number];

export interface Tetromino {
  readonly shape: Shape;
  readonly color: string;
}

export const TETROMINOES: Readonly<Record<TetrominoName, Tetromino>> = {
  I: { shape: [[1, 1, 1, 1]], color: 'cyan' },
  J: {
    shape: [
      [1, 0, 0],
      [1, 1, 1],
    ],
    color: 'blue',
  },
  L: {
    shape: [
      [0, 0, 1],
      [1, 1, 1],
    ],
    color: 'orange',
  },
  O: {
    shape: [
      [1, 1],
      [1, 1],
    ],
    color: 'yellow',
  },
  S: {
    shape: [
      [0, 1, 1],
      [1, 1, 0],
    ],
    color: 'green',
  },
  T: {
    shape: [
      [0, 1, 0],
      [1, 1, 1],
    ],
    color: 'purple',
  },
  Z: {
    shape: [
      [1, 1, 0],
      [0, 1, 1],
    ],
    color: 'red',
  },
};

/** Picks a random tetromino. The generator is injectable so tests can be deterministic. */
export function randomTetromino(rng: () => number = Math.random): TetrominoName {
  // The fallback only matters if rng() returns exactly 1.
  return TETROMINO_NAMES[Math.floor(rng() * TETROMINO_NAMES.length)] ?? 'I';
}

/** Rotates a shape a quarter turn anticlockwise (transpose, then reverse the rows). */
export function rotate(shape: Shape): Shape {
  const columnCount = shape[0]?.length ?? 0;
  const transposed = Array.from({ length: columnCount }, (_, c) => shape.map((row): 0 | 1 => row[c] ?? 0));
  return transposed.reverse();
}
