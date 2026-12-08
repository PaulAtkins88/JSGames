import { describe, expect, it } from 'vitest';
import { TETROMINOES, TETROMINO_NAMES, randomTetromino, rotate, type Shape } from './tetrominoes';

describe('rotate', () => {
  it('turns a horizontal I into a vertical I', () => {
    expect(rotate(TETROMINOES.I.shape)).toEqual([[1], [1], [1], [1]]);
  });

  it('rotates a T a quarter turn anticlockwise', () => {
    expect(rotate(TETROMINOES.T.shape)).toEqual([
      [0, 1],
      [1, 1],
      [0, 1],
    ]);
  });

  it('leaves an O unchanged', () => {
    expect(rotate(TETROMINOES.O.shape)).toEqual(TETROMINOES.O.shape);
  });

  it('returns the original shape after four rotations', () => {
    for (const name of TETROMINO_NAMES) {
      const { shape } = TETROMINOES[name];
      const fourTimes = [1, 2, 3, 4].reduce<Shape>((current) => rotate(current), shape);
      expect(fourTimes, name).toEqual(shape);
    }
  });

  it('does not mutate its input', () => {
    const before = structuredClone(TETROMINOES.L.shape);
    rotate(TETROMINOES.L.shape);
    expect(TETROMINOES.L.shape).toEqual(before);
  });
});

describe('randomTetromino', () => {
  it('maps the generator range onto every tetromino', () => {
    expect(randomTetromino(() => 0)).toBe('I');
    expect(randomTetromino(() => 0.999)).toBe('Z');
  });
});
