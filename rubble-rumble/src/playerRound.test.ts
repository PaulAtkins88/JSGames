import { describe, expect, it } from 'vitest';
import { pieceShape, spawnPiece, type ActivePiece } from '../../src/shared/blocks/piece';
import type { BoardEffect } from './protocol/messages';
import { pieceAt } from './rules/bag';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard, type Board, type BoardCell } from './rules/cells';
import {
  BASE_DROP_INTERVAL_MS,
  MIN_DROP_INTERVAL_MS,
  PLAYER_ACTIONS,
  applyAction,
  dropIntervalMs,
  fallingPiece,
  ghostPiece,
  gravityStep,
  landEffects,
  resync,
  spawnNext,
  startRound,
  type PlayerAction,
  type PlayerRound,
} from './playerRound';

const SEED = 12345;
const FILL: BoardCell = { kind: 'rubble' };

/** A board with the given rows filled, optionally leaving some columns empty. */
function boardWith(rows: readonly number[], emptyCols: readonly number[] = []): Board {
  return createBoard().map((cells, r) =>
    cells.map((cell, c) => (rows.includes(r) && !emptyCols.includes(c) ? FILL : cell)),
  );
}

const withBoard = (round: PlayerRound, board: Board): PlayerRound => ({ ...round, board });

/** Solo play: an action, then the next piece straight after any lock. */
const soloAction = (round: PlayerRound, action: PlayerAction): PlayerRound => spawnNext(applyAction(round, action));
const soloGravity = (round: PlayerRound): PlayerRound => spawnNext(gravityStep(round));

/** Finds a seed whose first piece is the named one. */
function seedStartingWith(name: string): number {
  for (let seed = 0; seed < 1000; seed++) {
    if (pieceAt(seed, 0) === name) {
      return seed;
    }
  }
  throw new Error(`no seed starts with ${name}`);
}

function expectLockedAt(board: Board, piece: ActivePiece): void {
  for (const [r, shapeRow] of pieceShape(piece).entries()) {
    for (const [c, filled] of shapeRow.entries()) {
      if (filled === 1) {
        expect(board[piece.row + r]?.[piece.col + c]).toEqual({ kind: 'tetromino', name: piece.name });
      }
    }
  }
}

const knockedOut = (round: PlayerRound): PlayerRound => ({ ...round, state: { kind: 'knockedOut' } });

describe('startRound', () => {
  it('spawns the first piece of the seed on an empty board', () => {
    const round = startRound(SEED);
    expect(round.state).toEqual({ kind: 'falling', piece: spawnPiece(createBoard(), pieceAt(SEED, 0)) });
    expect(round.pieceIndex).toBe(0);
    expect(round.linesCleared).toBe(0);
  });
});

describe('moves and turns', () => {
  it('moves left and right', () => {
    const round = startRound(SEED);
    const col = fallingPiece(round)?.col ?? 0;
    expect(fallingPiece(applyAction(round, 'left'))?.col).toBe(col - 1);
    expect(fallingPiece(applyAction(round, 'right'))?.col).toBe(col + 1);
  });

  it('is blocked at the walls', () => {
    let round = startRound(SEED);
    for (let i = 0; i < BOARD_WIDTH; i++) {
      round = applyAction(round, 'left');
    }
    expect(fallingPiece(round)?.col).toBe(0);
    expect(applyAction(round, 'left')).toBe(round);
    for (let i = 0; i < BOARD_WIDTH; i++) {
      round = applyAction(round, 'right');
    }
    const piece = fallingPiece(round);
    const shapeWidth = piece === null ? 0 : (pieceShape(piece)[0]?.length ?? 0);
    expect(piece?.col).toBe(BOARD_WIDTH - shapeWidth);
    expect(applyAction(round, 'right')).toBe(round);
  });

  it('turns both ways, and the turns undo each other', () => {
    const round = startRound(seedStartingWith('T'));
    const clockwise = applyAction(round, 'rotateClockwise');
    const anticlockwise = applyAction(round, 'rotateAnticlockwise');
    expect(fallingPiece(clockwise)?.rotation).toBe(1);
    expect(fallingPiece(anticlockwise)?.rotation).toBe(3);
    expect(fallingPiece(applyAction(clockwise, 'rotateAnticlockwise'))).toEqual(fallingPiece(round));
  });

  it('does not turn into a blocked spot', () => {
    // A flat I at the spawn row cannot turn upright when the squares below are filled.
    const round = startRound(seedStartingWith('I'));
    const blocked = withBoard(round, boardWith([1, 2, 3]));
    expect(applyAction(blocked, 'rotateClockwise')).toBe(blocked);
  });

  it('soft drop moves down one row, and does nothing when resting', () => {
    const round = startRound(SEED);
    expect(fallingPiece(applyAction(round, 'softDrop'))?.row).toBe(1);
    const resting = withBoard(round, boardWith([2, 3, 4]));
    const rested = applyAction(resting, 'softDrop');
    expect(applyAction(rested, 'softDrop')).toBe(rested);
  });
});

describe('gravity and locking', () => {
  it('falls a row per step', () => {
    expect(fallingPiece(gravityStep(startRound(SEED)))?.row).toBe(1);
  });

  it('locks a resting piece and waits for the next piece', () => {
    const round = startRound(SEED);
    const landed = ghostPiece(round);
    let current = round;
    while (current.state.kind === 'falling') {
      current = gravityStep(current);
    }
    expect(current.state).toEqual({ kind: 'locked', piece: landed, linesBefore: 0 });
    expect(current.pieceIndex).toBe(0);
    expect(gravityStep(current)).toBe(current);
  });

  it('in solo play, locks a resting piece on the next step and spawns the next piece', () => {
    const round = startRound(SEED);
    const landed = ghostPiece(round);
    let current = round;
    for (let i = 0; i < BOARD_HEIGHT; i++) {
      current = soloGravity(current);
    }
    expect(current.pieceIndex).toBe(1);
    expect(fallingPiece(current)?.name).toBe(pieceAt(SEED, 1));
    expect(current.board[landed?.row ?? 0]?.some((cell) => cell !== null)).toBe(true);
  });
});

describe('hard drop and ghost', () => {
  it('locks at the ghost position, then spawns the next piece', () => {
    const round = startRound(SEED);
    const ghost = ghostPiece(round);
    if (ghost === null) {
      throw new Error('expected a ghost');
    }
    const locked = applyAction(round, 'hardDrop');
    expect(locked.state).toEqual({ kind: 'locked', piece: ghost, linesBefore: 0 });
    expectLockedAt(locked.board, ghost);
    const next = spawnNext(locked);
    expect(next.pieceIndex).toBe(1);
    expect(fallingPiece(next)).toEqual(spawnPiece(next.board, pieceAt(SEED, 1)));
  });

  it('ghost always equals where a hard drop lands, across several actions', () => {
    const actions: readonly PlayerAction[] = [
      'left',
      'rotateAnticlockwise',
      'softDrop',
      'right',
      'right',
      'rotateClockwise',
    ];
    let round = startRound(SEED);
    for (const action of actions) {
      round = soloAction(round, action);
      const ghost = ghostPiece(round);
      if (ghost === null) {
        throw new Error('expected a ghost while the round is running');
      }
      expectLockedAt(applyAction(round, 'hardDrop').board, ghost);
    }
  });

  it('has no ghost or falling piece while locked or knocked out', () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    expect(ghostPiece(locked)).toBeNull();
    expect(fallingPiece(locked)).toBeNull();
    expect(ghostPiece(knockedOut(locked))).toBeNull();
  });
});

describe('line clears', () => {
  it('clears a full row and counts it', () => {
    // Bottom two rows full except the two columns an O piece fills when it lands.
    const round = startRound(seedStartingWith('O'));
    const bottom = BOARD_HEIGHT - 1;
    let current = withBoard(round, boardWith([bottom, bottom - 1], [4, 5]));
    // The O spawns at columns 4 and 5.
    expect(fallingPiece(current)?.col).toBe(4);
    current = soloAction(current, 'hardDrop');
    expect(current.linesCleared).toBe(2);
    expect(current.board.every((row) => row.every((cell) => cell === null))).toBe(true);
  });
});

describe('spawnNext', () => {
  it('knocks the player out when the next spawn is blocked', () => {
    // Fill the top rows beneath the falling piece so it locks at the top.
    const full = withBoard(startRound(SEED), boardWith([2, 3], [0]));
    const knocked = soloAction(full, 'hardDrop');
    expect(knocked.state).toEqual({ kind: 'knockedOut' });
    expect(knocked.pieceIndex).toBe(1);
  });

  it('does nothing unless a piece is locked', () => {
    const round = startRound(SEED);
    expect(spawnNext(round)).toBe(round);
    expect(spawnNext(knockedOut(round))).toEqual(knockedOut(round));
  });
});

describe('resync', () => {
  it("takes the server's board and spawns the piece it names", () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    const board = boardWith([BOARD_HEIGHT - 1], [0]);
    const synced = resync(locked, board, 5);
    expect(synced.board).toBe(board);
    expect(synced.pieceIndex).toBe(5);
    expect(synced.state).toEqual({ kind: 'falling', piece: spawnPiece(board, pieceAt(SEED, 5)) });
    expect(synced.seed).toBe(SEED);
  });

  it('takes back the line clears of a refused lock', () => {
    const bottom = BOARD_HEIGHT - 1;
    const full = withBoard(startRound(seedStartingWith('O')), boardWith([bottom, bottom - 1], [4, 5]));
    const locked = applyAction({ ...full, linesCleared: 3 }, 'hardDrop');
    expect(locked.linesCleared).toBe(5);
    expect(resync(locked, boardWith([bottom]), 0).linesCleared).toBe(3);
  });

  it('keeps the line count when no lock is waiting', () => {
    const round = { ...startRound(SEED), linesCleared: 4 };
    expect(resync(round, boardWith([]), 0).linesCleared).toBe(4);
  });

  it('knocks the player out when that piece cannot spawn', () => {
    const synced = resync(startRound(SEED), boardWith([0, 1, 2]), 3);
    expect(synced.state).toEqual({ kind: 'knockedOut' });
  });
});

describe('knocked out', () => {
  it('ignores every action and gravity step', () => {
    const knocked = knockedOut(startRound(SEED));
    for (const action of PLAYER_ACTIONS) {
      expect(applyAction(knocked, action)).toBe(knocked);
    }
    expect(gravityStep(knocked)).toBe(knocked);
  });
});

describe('a locked piece waiting for its reply', () => {
  it('ignores every action', () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    for (const action of PLAYER_ACTIONS) {
      expect(applyAction(locked, action)).toBe(locked);
    }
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

describe('landEffects', () => {
  const locked = (): PlayerRound => applyAction(startRound(SEED), 'hardDrop');
  const rubbleRows = (...gapColumns: number[]): BoardEffect => ({ kind: 'rubbleRows', gapColumns });

  it('pushes rubble rows up from the bottom of a locked board', () => {
    const before = locked();
    const after = landEffects(before, [rubbleRows(2, 5)]);
    expect(after.state).toBe(before.state);
    expect(after.board[BOARD_HEIGHT - 1]?.[5]).toBeNull();
    expect(after.board[BOARD_HEIGHT - 1]?.[4]).toEqual({ kind: 'rubble' });
    expect(after.board[BOARD_HEIGHT - 2]?.[2]).toBeNull();
    expect(after.board[BOARD_HEIGHT - 2]?.[3]).toEqual({ kind: 'rubble' });
    // The locked piece moved up two rows with the stack.
    expect(after.board.flat().filter((cell) => cell?.kind === 'tetromino')).toHaveLength(4);
  });

  it('puts charges on blocks of the stack', () => {
    const before = withBoard(locked(), boardWith([BOARD_HEIGHT - 1]));
    const after = landEffects(before, [
      { kind: 'chargesPlaced', charges: [{ row: BOARD_HEIGHT - 1, col: 3, charge: 'spike' }] },
    ]);
    expect(after.board[BOARD_HEIGHT - 1]?.[3]).toEqual({ kind: 'charge', charge: 'spike' });
  });

  it('stacks a spike on a column', () => {
    const after = landEffects(withBoard(locked(), createBoard()), [{ kind: 'spike', column: 0 }]);
    for (const row of [BOARD_HEIGHT - 1, BOARD_HEIGHT - 2, BOARD_HEIGHT - 3]) {
      expect(after.board[row]?.[0]).toEqual({ kind: 'rubble' });
    }
  });

  it('tilts the stack one column', () => {
    const before = withBoard(locked(), boardWith([BOARD_HEIGHT - 1], [0]));
    const after = landEffects(before, [{ kind: 'tilt', direction: 1 }]);
    // The gap at column 0 moved to column 1; the last block wrapped round to column 0.
    expect(after.board[BOARD_HEIGHT - 1]?.[0]).toEqual(FILL);
    expect(after.board[BOARD_HEIGHT - 1]?.[1]).toBeNull();
    expect(after.board[BOARD_HEIGHT - 1]?.[2]).toEqual(FILL);
  });

  it('knocks the player out when a solid square is pushed off the top', () => {
    const tall = withBoard(locked(), boardWith([0]));
    expect(landEffects(tall, [rubbleRows(0)]).state).toEqual({ kind: 'knockedOut' });
  });

  it('stops applying effects once one overflows', () => {
    const tall = withBoard(locked(), boardWith([0]));
    const after = landEffects(tall, [rubbleRows(0), { kind: 'tilt', direction: 1 }]);
    const plain = landEffects(tall, [rubbleRows(0)]);
    expect(after.board).toEqual(plain.board);
    expect(after.state).toEqual({ kind: 'knockedOut' });
  });

  it('leaves a falling or knocked out round alone', () => {
    const falling = startRound(SEED);
    expect(landEffects(falling, [rubbleRows(0)])).toBe(falling);
    const out = knockedOut(falling);
    expect(landEffects(out, [rubbleRows(0)])).toBe(out);
  });
});
