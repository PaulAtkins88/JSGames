import {
  MAX_PLAYER_NAME_LENGTH,
  MAX_SEATS,
  playerNameSchema,
  type ErrorCode,
  type PlayerSummary,
  type Seat,
} from '../protocol/messages';
import { normaliseRoomCode } from '../protocol/roomCode';

const ERROR_TEXT: Readonly<Record<ErrorCode, string>> = {
  invalidMessage: 'The room server did not understand that. Try again.',
  protocolMismatch: 'This page is out of date. Reload it to play.',
  roomNotFound: 'No room has that code. Check it and try again.',
  roomFull: `That room is full: ${MAX_SEATS} players is the most.`,
};

export const errorText = (code: ErrorCode): string => ERROR_TEXT[code];

/** The same page with only `?room=CODE`: any other query and any hash are dropped. */
export function joinLink(pageHref: string, code: string): string {
  const url = new URL(pageHref);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

/** The room code in a page's query string, or null when it is missing or cannot be a code. */
export function roomCodeFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get('room');
  return value === null ? null : normaliseRoomCode(value);
}

/** For example "Seat 2: Sam (host) (you)". */
export function playerLabel(player: PlayerSummary, hostSeat: Seat, mySeat: Seat | null): string {
  const host = player.seat === hostSeat ? ' (host)' : '';
  const you = player.seat === mySeat ? ' (you)' : '';
  return `Seat ${player.seat}: ${player.name}${host}${you}`;
}

/** The trimmed name when it is acceptable, otherwise a message for the form. Reuses the protocol's rules. */
export type NameCheck = { readonly ok: true; readonly name: string } | { readonly ok: false; readonly message: string };

export function checkName(text: string): NameCheck {
  const parsed = playerNameSchema.safeParse(text);
  return parsed.success
    ? { ok: true, name: parsed.data }
    : { ok: false, message: `Enter a name of 1 to ${MAX_PLAYER_NAME_LENGTH} characters.` };
}

export type CodeCheck = { readonly ok: true; readonly code: string } | { readonly ok: false; readonly message: string };

export function checkCode(text: string): CodeCheck {
  const code = normaliseRoomCode(text);
  return code === null ? { ok: false, message: 'Enter the 4-character room code.' } : { ok: true, code };
}
