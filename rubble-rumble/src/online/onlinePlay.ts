import {
  CLOSING_ERROR_CODES,
  type ClientMessage,
  type ErrorCode,
  type PlayerSummary,
  type Seat,
} from '../protocol/messages';
import { spawnNext, type PlayerRound } from '../playerRound';

/** The pure decisions of an online round: what to send after a lock, and what each reply changes. */

export type LockMessage = Extract<ClientMessage, { type: 'lock' }>;

/** True for an error that ends the connection; any other error leaves the player in the room. */
export const isClosingError = (code: ErrorCode): boolean => CLOSING_ERROR_CODES.some((closing) => closing === code);

/** The placement to send for a piece waiting for its reply, or null when no piece is locked. */
export function lockMessage(round: PlayerRound): LockMessage | null {
  if (round.state.kind !== 'locked') {
    return null;
  }
  const { rotation, row, col } = round.state.piece;
  return { type: 'lock', pieceIndex: round.pieceIndex, rotation, row, col };
}

/** The server took the lock of `pieceIndex`: spawn the next piece. A reply for any other piece changes nothing. */
export const afterLockAccepted = (round: PlayerRound, pieceIndex: number): PlayerRound =>
  round.state.kind === 'locked' && round.pieceIndex === pieceIndex ? spawnNext(round) : round;

/** The room server is the truth about who is in the round: out there means out here. */
export const applyRoomVerdict = (round: PlayerRound, inRound: boolean): PlayerRound =>
  inRound || round.state.kind === 'knockedOut' ? round : { ...round, state: { kind: 'knockedOut' } };

/** The other players in the round, in seat order: one mini board each. */
export const opponentsInRound = (players: readonly PlayerSummary[], mySeat: Seat | null): readonly PlayerSummary[] =>
  players.filter((player) => player.inRound && player.seat !== mySeat);

/** Whether `seat` is still playing the current round. */
export const isInRound = (players: readonly PlayerSummary[], seat: Seat | null): boolean =>
  players.some((player) => player.seat === seat && player.inRound);
