/** A tetromino footprint: 1 marks a filled square, 0 an empty one. */
export type Shape = readonly (readonly (0 | 1)[])[];

export const TETROMINO_NAMES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'] as const;
export type TetrominoName = (typeof TETROMINO_NAMES)[number];

/** Spawn shapes. Colour is presentation, so it lives with each game's renderer, not here. */
export const TETROMINO_SHAPES: Readonly<Record<TetrominoName, Shape>> = {
  I: [[1, 1, 1, 1]],
  J: [
    [1, 0, 0],
    [1, 1, 1],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
  ],
};

export type RotationDirection = 'clockwise' | 'anticlockwise';

/** Clockwise quarter turns from the spawn shape. */
export type Rotation = 0 | 1 | 2 | 3;
export const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];

/** Narrows an untrusted number (from the network, say) to a rotation. */
export const isRotation = (value: number): value is Rotation => ROTATIONS.some((rotation) => rotation === value);

/** Rotates a shape a quarter turn clockwise (reverse the rows, then transpose). */
export function rotateClockwise(shape: Shape): Shape {
  const columnCount = shape[0]?.length ?? 0;
  return Array.from({ length: columnCount }, (_, c) =>
    shape.map((_row, r): 0 | 1 => shape[shape.length - 1 - r]?.[c] ?? 0),
  );
}

/** Rotates a shape a quarter turn anticlockwise (transpose, then reverse the rows). */
export function rotateAnticlockwise(shape: Shape): Shape {
  const columnCount = shape[0]?.length ?? 0;
  const transposed = Array.from({ length: columnCount }, (_, c) => shape.map((row): 0 | 1 => row[c] ?? 0));
  return transposed.reverse();
}

/** The rotation after one quarter turn, wrapping 3 to 0 and 0 to 3. */
export function turn(rotation: Rotation, direction: RotationDirection): Rotation {
  const next = direction === 'clockwise' ? rotation + 1 : rotation + 3;
  return ROTATIONS[next % 4] ?? 0;
}

/** The shape of a tetromino after the given number of clockwise quarter turns from spawn. */
export function shapeAt(name: TetrominoName, rotation: Rotation): Shape {
  let shape = TETROMINO_SHAPES[name];
  for (let turns = 0; turns < rotation; turns++) {
    shape = rotateClockwise(shape);
  }
  return shape;
}
