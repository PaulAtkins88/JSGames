import type { LockRejection, Seat } from '../../../../rubble-rumble/src/protocol/messages';
import { pieceAt } from '../../../../rubble-rumble/src/rules/bag';
import { createBoard, type Board } from '../../../../rubble-rumble/src/rules/cells';
import { lockAndClear } from '../../../../rubble-rumble/src/rules/lock';
import { checkPlacement, type Placement } from '../../../../rubble-rumble/src/rules/placement';
import { spawnPiece } from '../../../../src/shared/blocks/piece';

/** One player still in a round: the server's own copy of their board and which piece they lock next. */
export interface RoundPlayer {
  readonly seat: Seat;
  readonly board: Board;
  readonly nextPieceIndex: number;
}

/**
 * One round (CONTEXT.md): the piece sequence comes from `seed`, and `players` holds only those still
 * in it. A player who is knocked out, or who leaves the room, is taken out.
 */
export interface Round {
  readonly seed: number;
  readonly players: readonly RoundPlayer[];
}

export type RoundLockOutcome =
  /** The seat is not in the round (knocked out, or never in it). The caller ignores the message. */
  | { readonly type: 'notInRound' }
  /** The server's board is unchanged; `pieceIndex` is the piece it expects next. */
  | {
      readonly type: 'rejected';
      readonly reason: LockRejection;
      readonly pieceIndex: number;
      readonly board: Board;
    }
  | {
      readonly type: 'accepted';
      readonly round: Round;
      /** The piece that was locked. */
      readonly pieceIndex: number;
      readonly linesCleared: number;
      readonly board: Board;
      readonly knockedOut: boolean;
    };

/** A round with every given seat on an empty board, about to lock piece 0. */
export const startRound = (seed: number, seats: readonly Seat[]): Round => ({
  seed,
  players: seats.map((seat) => ({ seat, board: createBoard(), nextPieceIndex: 0 })),
});

export const isInRound = (round: Round, seat: Seat): boolean => round.players.some((player) => player.seat === seat);

export const removeFromRound = (round: Round, seat: Seat): Round => ({
  ...round,
  players: round.players.filter((player) => player.seat !== seat),
});

/**
 * Checks one lock from `seat` with the shared placement rules and, when it passes, locks it. A
 * player whose next piece has no room to spawn is knocked out and leaves `round.players`.
 */
export function lockInRound(round: Round, seat: Seat, placement: Placement): RoundLockOutcome {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined) {
    return { type: 'notInRound' };
  }
  const { board, nextPieceIndex } = player;
  const checked = checkPlacement(board, round.seed, nextPieceIndex, placement);
  if (!checked.ok) {
    return { type: 'rejected', reason: checked.reason, pieceIndex: nextPieceIndex, board };
  }
  const locked = lockAndClear(board, checked.piece);
  const knockedOut = spawnPiece(locked.board, pieceAt(round.seed, nextPieceIndex + 1)) === null;
  const updated: RoundPlayer = { seat, board: locked.board, nextPieceIndex: nextPieceIndex + 1 };
  const next: Round = knockedOut
    ? removeFromRound(round, seat)
    : { ...round, players: round.players.map((candidate) => (candidate.seat === seat ? updated : candidate)) };
  return {
    type: 'accepted',
    round: next,
    pieceIndex: nextPieceIndex,
    linesCleared: locked.linesCleared,
    board: locked.board,
    knockedOut,
  };
}
