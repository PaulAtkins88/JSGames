/** The pure decisions of getting back into a room after the connection drops. */

import {
  PROTOCOL_VERSION,
  REPLACED_CLOSE_CODE,
  isClosingError,
  type ClientMessage,
  type ErrorCode,
} from '../protocol/messages';

/**
 * How long to wait before each rejoin attempt, in order. They add up to 15 seconds of waiting, so
 * the last attempt starts well inside the 30 seconds a player in a round has before they are
 * knocked out.
 */
export const RECONNECT_DELAYS_MS: readonly number[] = [1000, 2000, 4000, 8000];

/**
 * Why the page stopped trying: another connection took the seat (`replaced`), the attempts ran
 * out (`gaveUp`), or the first connection never worked (`unreachable`).
 */
export type LostReason = 'replaced' | 'gaveUp' | 'unreachable';

export type AfterClose =
  { readonly kind: 'retry'; readonly delayMs: number } | { readonly kind: 'lost'; readonly reason: LostReason };

/**
 * What to do when a socket closes without being asked to. `hasToken` is whether there is a seat to
 * take back; `failedAttempts` is how many rejoin attempts have already failed since the last
 * `welcome`.
 */
export function afterClose(closeCode: number, hasToken: boolean, failedAttempts: number): AfterClose {
  if (closeCode === REPLACED_CLOSE_CODE) {
    return { kind: 'lost', reason: 'replaced' };
  }
  if (!hasToken) {
    return { kind: 'lost', reason: 'unreachable' };
  }
  const delayMs = RECONNECT_DELAYS_MS[failedAttempts];
  return delayMs === undefined ? { kind: 'lost', reason: 'gaveUp' } : { kind: 'retry', delayMs };
}

/**
 * Whether an error is a drop to rejoin from rather than the end: `rateLimited` says nothing about
 * the seat, so with a seat to take back the close that follows is handled like an unexpected drop
 * (the usual backoff and attempt cap).
 */
export const rejoinsAfterError = (code: ErrorCode, hasToken: boolean): boolean => code === 'rateLimited' && hasToken;

/** Whether an error from the server ends the session: a closing error, unless the session rejoins after it. */
export const endsSession = (code: ErrorCode, hasToken: boolean): boolean =>
  isClosingError(code) && !rejoinsAfterError(code, hasToken);

/**
 * Whether to tell the server to free the seat before closing: the session ends on this error and
 * has a seat (it was sent `welcome`), which would otherwise be held for the grace time.
 */
export const freesSeatOnError = (code: ErrorCode, hasToken: boolean, hasSeat: boolean): boolean =>
  hasSeat && endsSession(code, hasToken);

export type RejoinMessage = Extract<ClientMessage, { type: 'rejoinRoom' }>;

export const rejoinMessage = (roomCode: string, reconnectToken: string): RejoinMessage => ({
  type: 'rejoinRoom',
  protocolVersion: PROTOCOL_VERSION,
  roomCode,
  reconnectToken,
});
