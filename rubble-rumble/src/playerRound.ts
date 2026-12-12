import { landingPiece, movePiece, rotatePiece, spawnPiece, type ActivePiece } from '../../src/shared/blocks/piece';
import { pieceAt } from './rules/bag';
import { createBoard, type Board } from './rules/cells';
import { lockAndClear } from './rules/lock';
import type { BoardEffect } from './protocol/messages';
import { applyEffects } from './rules/effects';

/**
 * Where one player's round stands. `locked` is a piece already written into the board, waiting for
 * the next spawn; `linesBefore` is the line count from before that lock, so a resync can undo it.
 */
export type RoundState =
  | { readonly kind: 'falling'; readonly piece: ActivePiece }
  | { readonly kind: 'locked'; readonly piece: ActivePiece; readonly linesBefore: number }
  | { readonly kind: 'knockedOut' };

/** One player's round: a board, a seeded piece sequence and the falling piece. Immutable. */
export interface PlayerRound {
  readonly board: Board;
  /** Unsigned 32-bit seed for `pieceAt`. */
  readonly seed: number;
  /** Index (into `pieceAt`) of the falling or just-locked piece. */
  readonly pieceIndex: number;
  readonly linesCleared: number;
  readonly state: RoundState;
}

export const PLAYER_ACTIONS = [
  'left',
  'right',
  'softDrop',
  'rotateClockwise',
  'rotateAnticlockwise',
  'hardDrop',
] as const;
export type PlayerAction = (typeof PLAYER_ACTIONS)[number];

/** Gravity rate: these are numbers to tune after playtests. */
export const BASE_DROP_INTERVAL_MS = 1000;
export const DROP_INTERVAL_STEP_MS = 20;
export const MIN_DROP_INTERVAL_MS = 100;

/** Milliseconds between gravity steps: quicker with every line cleared, down to a floor. */
export const dropIntervalMs = (linesCleared: number): number =>
  Math.max(MIN_DROP_INTERVAL_MS, BASE_DROP_INTERVAL_MS - DROP_INTERVAL_STEP_MS * linesCleared);

/** Spawns the piece at `pieceIndex` on `board`, or knocks the player out when it does not fit. */
function spawnAt(board: Board, seed: number, pieceIndex: number): RoundState {
  const piece = spawnPiece(board, pieceAt(seed, pieceIndex));
  return piece === null ? { kind: 'knockedOut' } : { kind: 'falling', piece };
}

export const startRound = (seed: number): PlayerRound => {
  const board = createBoard();
  return { board, seed, pieceIndex: 0, linesCleared: 0, state: spawnAt(board, seed, 0) };
};

/** Locks the piece and clears full rows. The next piece waits for `spawnNext`. */
function lock(round: PlayerRound, piece: ActivePiece): PlayerRound {
  const { board, linesCleared } = lockAndClear(round.board, piece);
  return {
    ...round,
    board,
    linesCleared: round.linesCleared + linesCleared,
    state: { kind: 'locked', piece, linesBefore: round.linesCleared },
  };
}

/** The placement the room server chose for a piece whose lock deadline passed (`forcedLock`). */
export interface Placement {
  readonly rotation: ActivePiece['rotation'];
  readonly row: number;
  readonly col: number;
}

/**
 * Locks the falling piece `pieceIndex` at the placement the room server chose. A round that is not
 * falling that piece (already locked and waiting for its reply, or knocked out) is left as it is: a
 * lock this page already sent is answered by the server's own rejection, which snaps the board.
 */
export function forceLock(round: PlayerRound, pieceIndex: number, placement: Placement): PlayerRound {
  if (round.state.kind !== 'falling' || round.pieceIndex !== pieceIndex) {
    return round;
  }
  const { rotation, row, col } = placement;
  return lock(round, { ...round.state.piece, rotation, row, col });
}

/** Spawns the piece after the locked one (rows are cleared first, so a clear cannot knock you out). */
export function spawnNext(round: PlayerRound): PlayerRound {
  if (round.state.kind !== 'locked') {
    return round;
  }
  const pieceIndex = round.pieceIndex + 1;
  return { ...round, pieceIndex, state: spawnAt(round.board, round.seed, pieceIndex) };
}

/**
 * Applies the room server's effects, in order, to a locked round's board before the next piece
 * spawns (the shared `applyEffects`, so the page and the server agree). An effect that pushes a solid
 * square off the top knocks the player out and the rest are not applied. Anything not locked is left as it is.
 */
export function landEffects(round: PlayerRound, effects: readonly BoardEffect[]): PlayerRound {
  if (round.state.kind !== 'locked') {
    return round;
  }
  const { board, overflowed } = applyEffects(round.board, effects);
  return overflowed ? { ...round, board, state: { kind: 'knockedOut' } } : { ...round, board };
}

/**
 * Snaps to the room server's board and spawns the piece it expects next. A locked piece that was
 * refused takes its line clears with it.
 */
export const resync = (round: PlayerRound, board: Board, pieceIndex: number): PlayerRound => ({
  ...round,
  board,
  pieceIndex,
  linesCleared: round.state.kind === 'locked' ? round.state.linesBefore : round.linesCleared,
  state: spawnAt(board, round.seed, pieceIndex),
});

const withPiece = (round: PlayerRound, piece: ActivePiece | null): PlayerRound =>
  piece === null ? round : { ...round, state: { kind: 'falling', piece } };

/** One player action on the falling piece. Anything else (locked, knocked out) is left as it is. */
export function applyAction(round: PlayerRound, action: PlayerAction): PlayerRound {
  if (round.state.kind !== 'falling') {
    return round;
  }
  const { piece } = round.state;
  const { board } = round;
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
      return lock(round, landingPiece(board, piece));
  }
}

/** One gravity step: fall a row, or lock the resting piece. */
export function gravityStep(round: PlayerRound): PlayerRound {
  if (round.state.kind !== 'falling') {
    return round;
  }
  const { piece } = round.state;
  const fallen = movePiece(round.board, piece, 'down');
  return fallen === null ? lock(round, piece) : withPiece(round, fallen);
}

/** Where the falling piece would land: drawn as an outline, and exactly where a hard drop locks it. */
export const ghostPiece = (round: PlayerRound): ActivePiece | null =>
  round.state.kind === 'falling' ? landingPiece(round.board, round.state.piece) : null;

/** The falling piece, or null while a lock waits or once knocked out. */
export const fallingPiece = (round: PlayerRound): ActivePiece | null =>
  round.state.kind === 'falling' ? round.state.piece : null;
