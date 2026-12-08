import { describe, expect, it } from 'vitest';
import { createGrid, lockPiece, type Grid } from '../../../src/shared/blocks/grid';
import { landingPiece, movePiece, rotatePiece, spawnPiece, type ActivePiece } from '../../../src/shared/blocks/piece';
import { TETROMINO_SHAPES } from '../../../src/shared/blocks/tetrominoes';
import { pieceAt } from './bag';
import { createBoard, type Board, type BoardCell } from './cells';
import { checkPlacement, isReachable, type Placement } from './placement';

const SEED = 2024;
const PIECE_INDEX = 3;
const NAME = pieceAt(SEED, PIECE_INDEX);
const SOLID: BoardCell = { kind: 'rubble' };

const placementOf = (piece: ActivePiece, pieceIndex = PIECE_INDEX): Placement => ({
  pieceIndex,
  rotation: piece.rotation,
  row: piece.row,
  col: piece.col,
});

const spawned = (board: Board): ActivePiece => {
  const piece = spawnPiece(board, NAME);
  if (piece === null) {
    throw new Error('test setup: spawn blocked');
  }
  return piece;
};

describe('checkPlacement', () => {
  it('accepts a hard-dropped spawn on an empty board', () => {
    const board = createBoard();
    const landed = landingPiece(board, spawned(board));
    expect(checkPlacement(board, SEED, PIECE_INDEX, placementOf(landed))).toEqual({ ok: true, piece: landed });
  });

  it('accepts a placement reached by moves and a rotation', () => {
    const board = createBoard();
    const moved = movePiece(board, spawned(board), 'left');
    const turned = moved && rotatePiece(board, moved, 'clockwise');
    if (!turned) {
      throw new Error('test setup: could not move and turn');
    }
    const landed = landingPiece(board, turned);
    expect(checkPlacement(board, SEED, PIECE_INDEX, placementOf(landed)).ok).toBe(true);
  });

  it('rejects the wrong piece index', () => {
    const board = createBoard();
    const landed = landingPiece(board, spawned(board));
    expect(checkPlacement(board, SEED, PIECE_INDEX, placementOf(landed, PIECE_INDEX + 1))).toEqual({
      ok: false,
      reason: 'wrongPiece',
    });
  });

  it('rejects overlapping, off-board and non-integer placements as not fitting', () => {
    const base = placementOf(landingPiece(createBoard(), spawned(createBoard())));
    const stacked = lockPiece(createBoard(), SOLID, TETROMINO_SHAPES.O, 18, 0);
    const reason = 'doesNotFit';
    expect(checkPlacement(stacked, SEED, PIECE_INDEX, { ...base, row: 18, col: 0 })).toEqual({ ok: false, reason });
    expect(checkPlacement(createBoard(), SEED, PIECE_INDEX, { ...base, col: -1 })).toEqual({ ok: false, reason });
    expect(checkPlacement(createBoard(), SEED, PIECE_INDEX, { ...base, row: 99 })).toEqual({ ok: false, reason });
    expect(checkPlacement(createBoard(), SEED, PIECE_INDEX, { ...base, row: 2.5 })).toEqual({ ok: false, reason });
  });

  it.each([4, -1, 1.5, Number.NaN, 1e12])('rejects rotation %d at once as not fitting', (rotation) => {
    const base = placementOf(landingPiece(createBoard(), spawned(createBoard())));
    expect(checkPlacement(createBoard(), SEED, PIECE_INDEX, { ...base, rotation })).toEqual({
      ok: false,
      reason: 'doesNotFit',
    });
  });

  it('rejects a floating placement', () => {
    const board = createBoard();
    const floating = placementOf(spawned(board));
    expect(checkPlacement(board, SEED, PIECE_INDEX, floating)).toEqual({ ok: false, reason: 'notResting' });
  });

  it('rejects a piece sealed in a pocket under an overhang', () => {
    // A full-width roof at row 10 over an empty chamber: the piece rests on the floor beneath it.
    const board: Board = createGrid<BoardCell>(10, 20).map((row, r) => (r === 10 ? row.map(() => SOLID) : row));
    const sealed: ActivePiece = { name: NAME, rotation: 0, row: 17, col: 3 };
    const fitting = placementOf(landingPiece(board, { ...sealed, row: 11 }));
    expect(checkPlacement(board, SEED, PIECE_INDEX, fitting)).toEqual({ ok: false, reason: 'unreachable' });
  });

  it('accepts a piece slid in under an overhang that is open at the side', () => {
    // A roof over columns 0 to 5 at row 17. The piece drops to the right of it, then slides left.
    const board: Board = createGrid<BoardCell>(10, 20).map((row, r) =>
      r === 17 ? row.map((cell, c) => (c <= 5 ? SOLID : cell)) : row,
    );
    const tucked = landingPiece(board, { name: NAME, rotation: 0, row: 18, col: 0 });
    expect(checkPlacement(board, SEED, PIECE_INDEX, placementOf(tucked))).toEqual({ ok: true, piece: tucked });
  });
});

describe('isReachable', () => {
  it('is false when the spawn is blocked', () => {
    const blocked: Grid<BoardCell> = lockPiece(createBoard(), SOLID, TETROMINO_SHAPES.I, 0, 3);
    const target: ActivePiece = { name: 'O', rotation: 0, row: 18, col: 0 };
    expect(isReachable(lockPiece(blocked, SOLID, TETROMINO_SHAPES.O, 0, 4), target)).toBe(false);
  });

  it('is true for a hard-dropped spawn', () => {
    const board = createBoard();
    expect(isReachable(board, landingPiece(board, spawned(board)))).toBe(true);
  });
});
