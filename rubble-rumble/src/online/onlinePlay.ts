/** The pure decisions of an online round: what to send after a lock, and what each reply changes. */

import type { BoardEffect, ClientMessage, PlayerSummary, Seat } from '../protocol/messages';
import { landRubble, spawnNext, type PlayerRound } from '../playerRound';
import { nextAim } from '../rules/aim';

export type LockMessage = Extract<ClientMessage, { type: 'lock' }>;

/** The placement to send for a piece waiting for its reply, or null when no piece is locked. */
export function lockMessage(round: PlayerRound): LockMessage | null {
  if (round.state.kind !== 'locked') {
    return null;
  }
  const { rotation, row, col } = round.state.piece;
  return { type: 'lock', pieceIndex: round.pieceIndex, rotation, row, col };
}

function applyEffect(round: PlayerRound, effect: BoardEffect): PlayerRound {
  switch (effect.kind) {
    case 'rubbleRows':
      return landRubble(round, effect.gapColumns);
  }
}

/**
 * The server took the lock of `pieceIndex`: apply its effects in order (rubble landing on the board),
 * then spawn the next piece unless the effects knocked the player out. A reply for any other piece
 * changes nothing.
 */
export function afterLockAccepted(
  round: PlayerRound,
  pieceIndex: number,
  effects: readonly BoardEffect[],
): PlayerRound {
  if (round.state.kind !== 'locked' || round.pieceIndex !== pieceIndex) {
    return round;
  }
  return spawnNext(effects.reduce(applyEffect, round));
}

/** The room server is the truth about who is in the round: out there means out here. */
export const applyRoomVerdict = (round: PlayerRound, inRound: boolean): PlayerRound =>
  inRound || round.state.kind === 'knockedOut' ? round : { ...round, state: { kind: 'knockedOut' } };

/** The other players in the round, in seat order: one mini board each. */
export const opponentsInRound = (players: readonly PlayerSummary[], mySeat: Seat | null): readonly PlayerSummary[] =>
  players.filter((player) => player.inRound && player.seat !== mySeat);

/** Whether `seat` is still playing the current round. */
export const isInRound = (players: readonly PlayerSummary[], seat: Seat | null): boolean =>
  players.some((player) => player.seat === seat && player.inRound);

const seatsInRound = (players: readonly PlayerSummary[]): readonly Seat[] =>
  players.filter((player) => player.inRound).map((player) => player.seat);

/** The aim after Tab: the next seat round the table from the current aim (or from your own seat). */
export const tabAim = (players: readonly PlayerSummary[], mySeat: Seat, currentAim: Seat | null): Seat | null =>
  nextAim(seatsInRound(players), currentAim ?? mySeat, mySeat);

/** The aim after pressing a seat's number: that seat when it is in the round and not yours, else null. */
export const seatAim = (players: readonly PlayerSummary[], mySeat: Seat, seat: Seat): Seat | null =>
  seat !== mySeat && isInRound(players, seat) ? seat : null;
