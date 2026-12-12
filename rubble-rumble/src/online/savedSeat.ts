/**
 * The seat this tab holds, kept in `sessionStorage` so a reload (or a restored tab) takes it back
 * with `rejoinRoom`. `sessionStorage` is per tab, so two tabs in one browser stay two players.
 */

import { PROTOCOL_VERSION, clientMessageSchema } from '../protocol/messages';

export interface SavedSeat {
  readonly roomCode: string;
  readonly reconnectToken: string;
}

/** The part of `Storage` this module uses, so tests can pass a plain object. */
export type SeatStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const SAVED_SEAT_KEY = 'rubbleRumble.seat';

/** The saved seat in `text`, or null when it is missing or is not a room code and a token. */
export function parseSavedSeat(text: string | null): SavedSeat | null {
  if (text === null) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  // The protocol's own rules for a room code and a token.
  const parsed = clientMessageSchema.safeParse(
    typeof json === 'object' && json !== null
      ? { ...json, type: 'rejoinRoom', protocolVersion: PROTOCOL_VERSION }
      : null,
  );
  return parsed.success && parsed.data.type === 'rejoinRoom'
    ? { roomCode: parsed.data.roomCode, reconnectToken: parsed.data.reconnectToken }
    : null;
}

export const serialiseSavedSeat = (seat: SavedSeat): string =>
  JSON.stringify({ roomCode: seat.roomCode, reconnectToken: seat.reconnectToken });

/** Storage can be missing or refuse (private modes, blocked cookies): then nothing is saved, and play goes on. */
function attempt<T>(action: () => T, fallback: T): T {
  try {
    return action();
  } catch {
    return fallback;
  }
}

export const loadSavedSeat = (storage: SeatStorage): SavedSeat | null =>
  attempt(() => parseSavedSeat(storage.getItem(SAVED_SEAT_KEY)), null);

export const saveSeat = (storage: SeatStorage, seat: SavedSeat): void =>
  attempt(() => storage.setItem(SAVED_SEAT_KEY, serialiseSavedSeat(seat)), undefined);

export const clearSavedSeat = (storage: SeatStorage): void =>
  attempt(() => storage.removeItem(SAVED_SEAT_KEY), undefined);

/**
 * The seat to take back on page load: the saved one, unless a join link names another room, in
 * which case the player came here to join that one.
 */
export const seatToResume = (saved: SavedSeat | null, linkedCode: string | null): SavedSeat | null =>
  saved !== null && (linkedCode === null || linkedCode === saved.roomCode) ? saved : null;
