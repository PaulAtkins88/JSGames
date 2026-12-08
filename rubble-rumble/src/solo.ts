import { clearLines, lockPiece } from '../../src/shared/blocks/grid';
import {
  landingPiece,
  movePiece,
  pieceShape,
  rotatePiece,
  spawnPiece,
  type ActivePiece,
} from '../../src/shared/blocks/piece';
import { pieceAt } from './rules/bag';
import { createBoard, type Board } from './rules/cells';

export type RoundStatus = 'running' | 'knockedOut';

/** One solo round: a board, a seeded piece sequence and the falling piece. Immutable. */
export interface SoloRound {
  readonly board: Board;
  /** Unsigned 32-bit seed for `pieceAt`. */
  readonly seed: number;
  /** Index (into `pieceAt`) of the falling piece. */
  readonly pieceIndex: number;
  /** Null once the player is knocked out. */
  readonly piece: ActivePiece | null;
  readonly linesCleared: number;
  readonly status: RoundStatus;
}

export const SOLO_ACTIONS = [
  'left',
  'right',
  'softDrop',
  'rotateClockwise',
  'rotateAnticlockwise',
  'hardDrop',
] as const;
export type SoloAction = (typeof SOLO_ACTIONS)[number];

/** Gravity rate: these are numbers to tune after playtests. */
export const BASE_DROP_INTERVAL_MS = 1000;
export const DROP_INTERVAL_STEP_MS = 20;
export const MIN_DROP_INTERVAL_MS = 100;

/** Milliseconds between gravity steps: quicker with every line cleared, down to a floor. */
export const dropIntervalMs = (linesCleared: number): number =>
  Math.max(MIN_DROP_INTERVAL_MS, BASE_DROP_INTERVAL_MS - DROP_INTERVAL_STEP_MS * linesCleared);

export function startRound(seed: number): SoloRound {
  const board = createBoard();
  const piece = spawnPiece(board, pieceAt(seed, 0));
  return { board, seed, pieceIndex: 0, piece, linesCleared: 0, status: piece === null ? 'knockedOut' : 'running' };
}

/** Locks the piece, clears full rows, then spawns the next piece (clearing first, so a clear cannot knock you out). */
function lockAndSpawn(round: SoloRound, piece: ActivePiece): SoloRound {
  const locked = lockPiece(
    round.board,
    { kind: 'tetromino', name: piece.name },
    pieceShape(piece),
    piece.row,
    piece.col,
  );
  const cleared = clearLines(locked);
  const pieceIndex = round.pieceIndex + 1;
  const next = spawnPiece(cleared.grid, pieceAt(round.seed, pieceIndex));
  return {
    ...round,
    board: cleared.grid,
    pieceIndex,
    piece: next,
    linesCleared: round.linesCleared + cleared.linesCleared,
    status: next === null ? 'knockedOut' : 'running',
  };
}

const withPiece = (round: SoloRound, piece: ActivePiece | null): SoloRound =>
  piece === null ? round : { ...round, piece };

export function applyAction(round: SoloRound, action: SoloAction): SoloRound {
  const { piece, board } = round;
  if (round.status !== 'running' || piece === null) {
    return round;
  }
  switch (action) {
    case 'left':
      return withPiece(round, movePiece(board, piece, 'left'));
    case 'right':
      return withPiece(round, movePiece(board, piece, 'right'));
    case 'softDrop':
      return withPiece(round, movePiece(board, piece, 'down'));
    case 'rotateClockwise':
      return withPiece(round, rotatePiece(board, piece, 'clockwise'));
    case 'rotateAnticlockwise':
      return withPiece(round, rotatePiece(board, piece, 'anticlockwise'));
    case 'hardDrop':
      return lockAndSpawn(round, landingPiece(board, piece));
  }
}

/** One gravity step: fall a row, or lock the resting piece. */
export function gravityStep(round: SoloRound): SoloRound {
  const { piece, board } = round;
  if (round.status !== 'running' || piece === null) {
    return round;
  }
  const fallen = movePiece(board, piece, 'down');
  return fallen === null ? lockAndSpawn(round, piece) : { ...round, piece: fallen };
}

/** Where the falling piece would land: drawn as an outline, and exactly where a hard drop locks it. */
export const ghostPiece = (round: SoloRound): ActivePiece | null =>
  round.piece === null ? null : landingPiece(round.board, round.piece);
