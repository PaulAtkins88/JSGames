import { describe, expect, it } from 'vitest';
import { createGrid, lockPiece, type Grid } from './grid';
import { isResting, landingPiece, movePiece, pieceShape, rotatePiece, spawnPiece, type ActivePiece } from './piece';
import { TETROMINO_SHAPES, shapeAt } from './tetrominoes';

type Cell = 'x';

const empty = (width = 10, height = 20): Grid<Cell> => createGrid<Cell>(width, height);
const piece = (overrides: Partial<ActivePiece> = {}): ActivePiece => ({
  name: 'T',
  rotation: 0,
  row: 5,
  col: 4,
  ...overrides,
});

describe('spawnPiece', () => {
  it('centres by width on a 10-wide grid', () => {
    expect(spawnPiece(empty(), 'I')).toEqual({ name: 'I', rotation: 0, row: 0, col: 3 });
    expect(spawnPiece(empty(), 'O')).toEqual({ name: 'O', rotation: 0, row: 0, col: 4 });
    expect(spawnPiece(empty(), 'T')).toEqual({ name: 'T', rotation: 0, row: 0, col: 3 });
  });

  it('reads the width from the grid', () => {
    expect(spawnPiece(empty(6, 8), 'I')?.col).toBe(1);
  });

  it('is null when the spawn squares are taken', () => {
    const blocked = lockPiece(empty(), 'x', TETROMINO_SHAPES.O, 0, 4);
    expect(spawnPiece(blocked, 'O')).toBeNull();
  });
});

describe('movePiece', () => {
  it('moves one square in each direction', () => {
    expect(movePiece(empty(), piece(), 'left')).toEqual(piece({ col: 3 }));
    expect(movePiece(empty(), piece(), 'right')).toEqual(piece({ col: 5 }));
    expect(movePiece(empty(), piece(), 'down')).toEqual(piece({ row: 6 }));
  });

  it('is null when blocked by a wall, the floor or a solid square', () => {
    expect(movePiece(empty(), piece({ col: 0 }), 'left')).toBeNull();
    expect(movePiece(empty(), piece({ col: 7 }), 'right')).toBeNull();
    expect(movePiece(empty(), piece({ row: 18 }), 'down')).toBeNull();
    const stacked = lockPiece(empty(), 'x', TETROMINO_SHAPES.O, 7, 4);
    expect(movePiece(stacked, piece({ row: 5 }), 'down')).toBeNull();
  });
});

describe('rotatePiece', () => {
  it('turns in place both ways, keeping the top-left', () => {
    expect(rotatePiece(empty(), piece(), 'clockwise')).toEqual(piece({ rotation: 1 }));
    expect(rotatePiece(empty(), piece(), 'anticlockwise')).toEqual(piece({ rotation: 3 }));
  });

  it('is null when the turned shape does not fit (no wall kicks)', () => {
    expect(rotatePiece(empty(), piece({ name: 'I', rotation: 1, col: 9 }), 'clockwise')).toBeNull();
    expect(rotatePiece(empty(), piece({ name: 'I', rotation: 0, row: 19, col: 3 }), 'clockwise')).toBeNull();
  });
});

describe('pieceShape', () => {
  it('is the shape at the current rotation', () => {
    expect(pieceShape(piece({ rotation: 2 }))).toEqual(shapeAt('T', 2));
  });
});

describe('isResting and landingPiece', () => {
  it('lands on the floor', () => {
    const landed = landingPiece(empty(), piece({ name: 'O', row: 0 }));
    expect(landed.row).toBe(18);
    expect(isResting(empty(), landed)).toBe(true);
    expect(isResting(empty(), piece({ name: 'O', row: 0 }))).toBe(false);
  });

  it('lands on a stack', () => {
    const stacked = lockPiece(empty(), 'x', TETROMINO_SHAPES.O, 18, 4);
    expect(landingPiece(stacked, piece({ name: 'O', row: 0, col: 4 })).row).toBe(16);
    expect(landingPiece(stacked, piece({ name: 'O', row: 0, col: 2 })).row).toBe(18);
  });

  it('returns the same piece when already resting; the ghost is the hard drop target', () => {
    const resting = landingPiece(empty(), piece());
    expect(landingPiece(empty(), resting)).toEqual(resting);
  });
});
