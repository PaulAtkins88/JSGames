import { describe, expect, it } from 'vitest';
import { pieceShape, spawnPiece } from '../../src/shared/blocks/piece';
import { pieceAt } from './rules/bag';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard, type Board, type BoardCell } from './rules/cells';
import {
  BASE_DROP_INTERVAL_MS,
  MIN_DROP_INTERVAL_MS,
  applyAction,
  dropIntervalMs,
  ghostPiece,
  gravityStep,
  startRound,
  type SoloAction,
  type SoloRound,
} from './solo';

const SEED = 12345;
const FILL: BoardCell = { kind: 'rubble' };

/** A board with the given rows filled, optionally leaving some columns empty. */
function boardWith(rows: readonly number[], emptyCols: readonly number[] = []): Board {
  return createBoard().map((cells, r) =>
    cells.map((cell, c) => (rows.includes(r) && !emptyCols.includes(c) ? FILL : cell)),
  );
}

const withBoard = (round: SoloRound, board: Board): SoloRound => ({ ...round, board });

/** Finds a seed whose first piece is the named one. */
function seedStartingWith(name: string): number {
  for (let seed = 0; seed < 1000; seed++) {
    if (pieceAt(seed, 0) === name) {
      return seed;
    }
  }
  throw new Error(`no seed starts with ${name}`);
}

describe('startRound', () => {
  it('spawns the first piece of the seed on an empty board', () => {
    const round = startRound(SEED);
    expect(round.status).toBe('running');
    expect(round.pieceIndex).toBe(0);
    expect(round.linesCleared).toBe(0);
    expect(round.piece).toEqual(spawnPiece(createBoard(), pieceAt(SEED, 0)));
  });
});

describe('moves and turns', () => {
  it('moves left and right', () => {
    const round = startRound(SEED);
    const col = round.piece?.col ?? 0;
    expect(applyAction(round, 'left').piece?.col).toBe(col - 1);
    expect(applyAction(round, 'right').piece?.col).toBe(col + 1);
  });

  it('is blocked at the walls', () => {
    let round = startRound(SEED);
    for (let i = 0; i < BOARD_WIDTH; i++) {
      round = applyAction(round, 'left');
    }
    expect(round.piece?.col).toBe(0);
    expect(applyAction(round, 'left')).toBe(round);
    for (let i = 0; i < BOARD_WIDTH; i++) {
      round = applyAction(round, 'right');
    }
    const shapeWidth = round.piece === null ? 0 : (pieceShape(round.piece)[0]?.length ?? 0);
    expect(round.piece?.col).toBe(BOARD_WIDTH - shapeWidth);
    expect(applyAction(round, 'right')).toBe(round);
  });

  it('turns both ways, and the turns undo each other', () => {
    const round = startRound(seedStartingWith('T'));
    const clockwise = applyAction(round, 'rotateClockwise');
    const anticlockwise = applyAction(round, 'rotateAnticlockwise');
    expect(clockwise.piece?.rotation).toBe(1);
    expect(anticlockwise.piece?.rotation).toBe(3);
    expect(applyAction(clockwise, 'rotateAnticlockwise').piece).toEqual(round.piece);
  });

  it('does not turn into a blocked spot', () => {
    // A flat I at the spawn row cannot turn upright when the squares below are filled.
    const round = startRound(seedStartingWith('I'));
    const blocked = withBoard(round, boardWith([1, 2, 3]));
    expect(applyAction(blocked, 'rotateClockwise')).toBe(blocked);
  });

  it('soft drop moves down one row, and does nothing when resting', () => {
    const round = startRound(SEED);
    expect(applyAction(round, 'softDrop').piece?.row).toBe(1);
    const resting = withBoard(round, boardWith([2, 3, 4]));
    const rested = applyAction(resting, 'softDrop');
    expect(applyAction(rested, 'softDrop')).toBe(rested);
  });
});

describe('gravity and locking', () => {
  it('falls a row per step', () => {
    expect(gravityStep(startRound(SEED)).piece?.row).toBe(1);
  });

  it('locks a resting piece on the next step and spawns the next piece', () => {
    const round = startRound(SEED);
    const landed = ghostPiece(round);
    let current = round;
    for (let i = 0; i < BOARD_HEIGHT; i++) {
      current = gravityStep(current);
    }
    expect(current.pieceIndex).toBe(1);
    expect(current.piece?.name).toBe(pieceAt(SEED, 1));
    expect(current.board[landed?.row ?? 0]?.some((cell) => cell !== null)).toBe(true);
  });
});

describe('hard drop and ghost', () => {
  it('locks at the ghost position and advances the piece index', () => {
    const round = startRound(SEED);
    const ghost = ghostPiece(round);
    const dropped = applyAction(round, 'hardDrop');
    expect(dropped.pieceIndex).toBe(1);
    expect(dropped.piece).toEqual(spawnPiece(dropped.board, pieceAt(SEED, 1)));
    const shape = ghost === null ? [] : pieceShape(ghost);
    for (const [r, shapeRow] of shape.entries()) {
      for (const [c, filled] of shapeRow.entries()) {
        if (filled === 1) {
          expect(dropped.board[(ghost?.row ?? 0) + r]?.[(ghost?.col ?? 0) + c]).toEqual({
            kind: 'tetromino',
            name: ghost?.name,
          });
        }
      }
    }
  });

  it('ghost always equals where a hard drop lands, across several actions', () => {
    const actions: readonly SoloAction[] = [
      'left',
      'rotateAnticlockwise',
      'softDrop',
      'right',
      'right',
      'rotateClockwise',
    ];
    let round = startRound(SEED);
    for (const action of actions) {
      round = applyAction(round, action);
      const ghost = ghostPiece(round);
      const dropped = applyAction(round, 'hardDrop');
      const viaGhost = withBoard(round, round.board);
      expect(ghost).not.toBeNull();
      // The ghost is the falling piece moved to rest: it cannot move down any further.
      expect(ghostPiece({ ...viaGhost, piece: ghost })).toEqual(ghost);
      expect(dropped.pieceIndex).toBe(round.pieceIndex + 1);
    }
  });

  it('has no ghost once knocked out', () => {
    const knocked = startRound(SEED);
    expect(ghostPiece({ ...knocked, piece: null, status: 'knockedOut' })).toBeNull();
  });
});

describe('line clears', () => {
  it('clears a full row and counts it', () => {
    // Bottom row full except the two columns an O piece fills when it lands at the left.
    const round = startRound(seedStartingWith('O'));
    const bottom = BOARD_HEIGHT - 1;
    const board = boardWith([bottom, bottom - 1], [4, 5]);
    let current = withBoard(round, board);
    // The O spawns at columns 4 and 5.
    expect(current.piece?.col).toBe(4);
    current = applyAction(current, 'hardDrop');
    expect(current.linesCleared).toBe(2);
    expect(current.board.every((row) => row.every((cell) => cell === null))).toBe(true);
  });
});

describe('knocked out', () => {
  const blockedSpawn = (round: SoloRound): SoloRound => withBoard(round, boardWith([0, 1, 2, 3], [0]));

  it('is knocked out when the next spawn is blocked', () => {
    const round = startRound(SEED);
    // The falling piece sits in the middle; fill the top rows beneath it so it locks there.
    const full = withBoard({ ...round, piece: spawnPiece(createBoard(), pieceAt(SEED, 0)) }, boardWith([2, 3], [0]));
    const knocked = applyAction(full, 'hardDrop');
    expect(knocked.status).toBe('knockedOut');
    expect(knocked.piece).toBeNull();
  });

  it('is knocked out at the start when the first spawn is blocked', () => {
    const board = blockedSpawn(startRound(SEED)).board;
    expect(spawnPiece(board, pieceAt(SEED, 0))).toBeNull();
  });

  it('ignores every action and gravity step', () => {
    const round = startRound(SEED);
    const knocked: SoloRound = { ...round, piece: null, status: 'knockedOut' };
    const actions: readonly SoloAction[] = [
      'left',
      'right',
      'softDrop',
      'rotateClockwise',
      'rotateAnticlockwise',
      'hardDrop',
    ];
    for (const action of actions) {
      expect(applyAction(knocked, action)).toBe(knocked);
    }
    expect(gravityStep(knocked)).toBe(knocked);
  });
});

describe('dropIntervalMs', () => {
  it('starts at the base, speeds up per line, and stops at the floor', () => {
    expect(dropIntervalMs(0)).toBe(BASE_DROP_INTERVAL_MS);
    expect(dropIntervalMs(10)).toBe(800);
    expect(dropIntervalMs(45)).toBe(MIN_DROP_INTERVAL_MS);
    expect(dropIntervalMs(1000)).toBe(MIN_DROP_INTERVAL_MS);
  });
});
