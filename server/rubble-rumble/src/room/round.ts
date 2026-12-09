import type { BoardEffect, LockRejection, Seat } from '../../../../rubble-rumble/src/protocol/messages';
import { nextAim } from '../../../../rubble-rumble/src/rules/aim';
import { pieceAt } from '../../../../rubble-rumble/src/rules/bag';
import { createBoard, type Board } from '../../../../rubble-rumble/src/rules/cells';
import { lockAndClear } from '../../../../rubble-rumble/src/rules/lock';
import { checkPlacement, type Placement } from '../../../../rubble-rumble/src/rules/placement';
import { addIncoming, addRubbleRows, attackRows, cancelIncoming } from '../../../../rubble-rumble/src/rules/rubble';
import { spawnPiece } from '../../../../src/shared/blocks/piece';

/** One player still in a round: the server's own copy of their board and which piece they lock next. */
export interface RoundPlayer {
  readonly seat: Seat;
  readonly board: Board;
  readonly nextPieceIndex: number;
  /** Who this player's line-clear attacks go to. Null only when nobody else is in the round. */
  readonly aim: Seat | null;
  /** Rubble rows waiting to land on this player at their next lock. */
  readonly incoming: number;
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
      /** The player's board after the lock, the line clear and any rubble that landed. */
      readonly board: Board;
      /** What the server did to the board after the lock, in order. */
      readonly effects: readonly BoardEffect[];
      readonly knockedOut: boolean;
    };

/** A round with every given seat on an empty board, about to lock piece 0, each aiming at the seat after their own. */
export const newRound = (seed: number, seats: readonly Seat[]): Round => ({
  seed,
  players: seats.map((seat) => ({
    seat,
    board: createBoard(),
    nextPieceIndex: 0,
    aim: nextAim(seats, seat, seat),
    incoming: 0,
  })),
});

export const isInRound = (round: Round, seat: Seat): boolean => round.players.some((player) => player.seat === seat);

/** Takes a player out. Whoever aimed at them moves on to the next seat still in the round. */
export function removeFromRound(round: Round, seat: Seat): Round {
  const remaining = round.players.filter((player) => player.seat !== seat);
  const seats = remaining.map((player) => player.seat);
  return {
    ...round,
    players: remaining.map((player) =>
      player.aim === seat ? { ...player, aim: nextAim(seats, seat, player.seat) } : player,
    ),
  };
}

/** Aims `seat` at `target`. The same round comes back when nothing changes: either seat is out, or it is their own. */
export function setAim(round: Round, seat: Seat, target: Seat): Round {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined || target === seat || !isInRound(round, target) || player.aim === target) {
    return round;
  }
  return {
    ...round,
    players: round.players.map((candidate) => (candidate === player ? { ...player, aim: target } : candidate)),
  };
}

interface IncomingLanding {
  readonly board: Board;
  readonly overflowed: boolean;
  readonly effects: readonly BoardEffect[];
}

/** Lands `incoming` rubble rows on a board, one drawn gap column each, as the effects the page replays. */
function landIncoming(board: Board, incoming: number, drawGapColumn: () => number): IncomingLanding {
  if (incoming === 0) {
    return { board, overflowed: false, effects: [] };
  }
  const gapColumns = Array.from({ length: incoming }, () => drawGapColumn());
  const landed = addRubbleRows(board, gapColumns);
  return { ...landed, effects: [{ kind: 'rubbleRows', gapColumns }] };
}

/**
 * Checks one lock from `seat` with the shared placement rules and, when it passes, locks it. The
 * lock's line clear first cancels the locker's own incoming and sends the rest to their aim, then
 * the locker's remaining incoming lands as rubble (`drawGapColumn` picks each row's gap). A player
 * whose next piece has no room to spawn, or whose board overflows, is knocked out and leaves
 * `round.players`.
 */
export function lockForSeat(
  round: Round,
  seat: Seat,
  placement: Placement,
  drawGapColumn: () => number,
): RoundLockOutcome {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined) {
    return { type: 'notInRound' };
  }
  const { nextPieceIndex } = player;
  const checked = checkPlacement(player.board, round.seed, nextPieceIndex, placement);
  if (!checked.ok) {
    return { type: 'rejected', reason: checked.reason, pieceIndex: nextPieceIndex, board: player.board };
  }
  const locked = lockAndClear(player.board, checked.piece);
  const { incoming, sent } = cancelIncoming(attackRows(locked.linesCleared), player.incoming);
  const { board, overflowed, effects } = landIncoming(locked.board, incoming, drawGapColumn);
  const updated: RoundPlayer = { ...player, board, nextPieceIndex: nextPieceIndex + 1, incoming: 0 };
  const knockedOut = overflowed || spawnPiece(board, pieceAt(round.seed, nextPieceIndex + 1)) === null;
  const players = round.players.map((candidate) => {
    if (candidate === player) {
      return updated;
    }
    return sent > 0 && candidate.seat === player.aim
      ? { ...candidate, incoming: addIncoming(candidate.incoming, sent) }
      : candidate;
  });
  const next: Round = knockedOut ? removeFromRound({ ...round, players }, seat) : { ...round, players };
  return {
    type: 'accepted',
    round: next,
    pieceIndex: nextPieceIndex,
    linesCleared: locked.linesCleared,
    board,
    effects,
    knockedOut,
  };
}
