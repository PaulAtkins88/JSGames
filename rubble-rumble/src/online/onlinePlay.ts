/** The pure decisions of an online round: what to send after a lock, and what each reply changes. */

import type { BoardEffect, ClientMessage, PlayerSummary, Seat, ServerMessage } from '../protocol/messages';
import { decodeBoard } from '../protocol/boardRows';
import { forceLock, landEffects, resync, spawnNext, startRound, type PlayerRound } from '../playerRound';
import { nextAim } from '../rules/aim';
import type { ChargeKind } from '../rules/cells';
import { worksWhenFired } from '../rules/charges';
import { EMPTY_BANK_TEXT, wrongWayText } from './roundText';

export type LockMessage = Extract<ClientMessage, { type: 'lock' }>;

/** The placement to send for a piece waiting for its reply, or null when no piece is locked. */
export function lockMessage(round: PlayerRound): LockMessage | null {
  if (round.state.kind !== 'locked') {
    return null;
  }
  const { rotation, row, col } = round.state.piece;
  return { type: 'lock', pieceIndex: round.pieceIndex, rotation, row, col };
}

/**
 * The server took the lock of `pieceIndex`: apply its effects in order (charges placed, incoming landing on the board),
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
  return spawnNext(landEffects(round, effects));
}

export type ForcedLockMessage = Extract<ServerMessage, { type: 'forcedLock' }>;

/**
 * The room server's lock deadline passed and it locked the falling piece where it spawned: lock
 * that placement here, land the effects and spawn the next piece, as after `lockAccepted`. A
 * message for any piece other than the one falling changes nothing.
 */
export function afterForcedLock(round: PlayerRound, message: ForcedLockMessage): PlayerRound {
  const locked = forceLock(round, message.pieceIndex, message);
  return locked === round ? round : afterLockAccepted(locked, message.pieceIndex, message.effects);
}

export type RoundSnapshotMessage = Extract<ServerMessage, { type: 'roundSnapshot' }>;

/**
 * This player's round rebuilt from the room server's snapshot (a rejoin during a round): the
 * board, the piece it expects next at the top and the line count that sets gravity. Null when the
 * player is not in the round: they watch. The bank, incoming, echo and aim are shown from the
 * snapshot by the board.
 */
export function roundFromSnapshot(snapshot: RoundSnapshotMessage): PlayerRound | null {
  const { own } = snapshot;
  if (own === null) {
    return null;
  }
  const rebuilt = resync(startRound(snapshot.seed), decodeBoard(own.board), own.pieceIndex);
  return { ...rebuilt, linesCleared: own.linesCleared };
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

/** What a charge key asks for: fire the front charge at the aim or on yourself, or move it to the back. */
export type BankCommand = { readonly kind: 'fire'; readonly at: 'aim' | 'self' } | { readonly kind: 'cycle' };

export interface BankDecision {
  /** The message for the room server, or null when nothing would change. */
  readonly send: ClientMessage | null;
  /** A short line for the round status, or null when there is nothing to say. */
  readonly text: string | null;
}

/**
 * What a charge key does with the bank as the page last saw it. A charge that would do nothing this
 * way (`FIRED_AT`) is not sent: the player is told why instead. The server decides
 * the same way, so this only saves a round trip and gives the reason.
 */
export function bankCommand(bank: readonly ChargeKind[], command: BankCommand): BankDecision {
  if (command.kind === 'cycle') {
    return { send: bank.length < 2 ? null : { type: 'cycleBank' }, text: null };
  }
  const [front] = bank;
  if (front === undefined) {
    return { send: null, text: EMPTY_BANK_TEXT };
  }
  if (!worksWhenFired(front, command.at)) {
    return { send: null, text: wrongWayText(front) };
  }
  return { send: { type: 'fireCharge', at: command.at }, text: null };
}
