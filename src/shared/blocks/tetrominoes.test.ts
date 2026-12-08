import { describe, expect, it } from 'vitest';
import {
  ROTATIONS,
  TETROMINO_NAMES,
  TETROMINO_SHAPES,
  rotateAnticlockwise,
  rotateClockwise,
  shapeAt,
  turn,
  type Shape,
} from './tetrominoes';

const repeat = (shape: Shape, times: number, rotate: (shape: Shape) => Shape): Shape =>
  Array.from({ length: times }).reduce<Shape>((current) => rotate(current), shape);

describe('rotation', () => {
  it('turns the I tetromino into a column', () => {
    expect(rotateClockwise(TETROMINO_SHAPES.I)).toEqual([[1], [1], [1], [1]]);
    expect(rotateAnticlockwise(TETROMINO_SHAPES.I)).toEqual([[1], [1], [1], [1]]);
  });

  it('turns the T tetromino clockwise so its stem points left', () => {
    expect(rotateClockwise(TETROMINO_SHAPES.T)).toEqual([
      [1, 0],
      [1, 1],
      [1, 0],
    ]);
  });

  it.each(TETROMINO_NAMES)('%s returns to its spawn shape after four turns either way', (name) => {
    const shape = TETROMINO_SHAPES[name];
    expect(repeat(shape, 4, rotateClockwise)).toEqual(shape);
    expect(repeat(shape, 4, rotateAnticlockwise)).toEqual(shape);
  });

  it.each(TETROMINO_NAMES)('%s: clockwise then anticlockwise is the identity', (name) => {
    const shape = TETROMINO_SHAPES[name];
    expect(rotateAnticlockwise(rotateClockwise(shape))).toEqual(shape);
    expect(rotateClockwise(rotateAnticlockwise(shape))).toEqual(shape);
  });

  it('returns a new shape and leaves the input alone', () => {
    const shape = TETROMINO_SHAPES.L;
    const copy = shape.map((row) => [...row]);
    expect(rotateClockwise(shape)).not.toBe(shape);
    expect(shape).toEqual(copy);
  });
});

describe('shapeAt', () => {
  it.each(TETROMINO_NAMES)('%s matches repeated clockwise turns', (name) => {
    for (const rotation of ROTATIONS) {
      expect(shapeAt(name, rotation)).toEqual(repeat(TETROMINO_SHAPES[name], rotation, rotateClockwise));
    }
  });
});

describe('turn', () => {
  it('moves one quarter turn each way', () => {
    expect(turn(0, 'clockwise')).toBe(1);
    expect(turn(2, 'anticlockwise')).toBe(1);
  });

  it('wraps in both directions', () => {
    expect(turn(3, 'clockwise')).toBe(0);
    expect(turn(0, 'anticlockwise')).toBe(3);
  });
});
