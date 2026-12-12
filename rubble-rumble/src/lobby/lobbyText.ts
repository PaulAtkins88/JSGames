import {
  MAX_PLAYER_NAME_LENGTH,
  MAX_SEATS,
  playerNameSchema,
  type ErrorCode,
  type PlayerSummary,
  type RoomPhase,
  type Seat,
} from '../protocol/messages';
import { normaliseRoomCode } from '../protocol/roomCode';
import type { LostReason } from '../online/reconnect';

const ERROR_TEXT: Readonly<Record<ErrorCode, string>> = {
  invalidMessage: 'The room server did not understand that. Try again.',
  // The page or the room server may be mid-update: either side can be the older one.
  protocolMismatch: 'The game was just updated. Reload this page in a few minutes to play.',
  roomNotFound: 'No room has that code. Check it and try again.',
  roomFull: `That room is full: ${MAX_SEATS} players is the most.`,
  notHost: 'Only the host can start a round.',
  cannotStart: 'The round cannot start yet: it needs 2 connected players, all ready.',
  rateLimited: 'Too many tries from here. Wait a few minutes, then try again.',
};

/** `roomNotFound` for a player trying to take a seat back means the seat is gone, not that a code was mistyped. */
const SEAT_GONE_TEXT =
  'Your seat in that room has expired or the room has closed. Create or join a room to play again.';

export const errorText = (code: ErrorCode, rejoining = false): string =>
  rejoining && code === 'roomNotFound' ? SEAT_GONE_TEXT : ERROR_TEXT[code];

export const RECONNECTING_TEXT = 'Reconnecting...';

/** Whether to forget the saved seat after this error: not for `rateLimited`, which says nothing about the seat. */
export const forgetsSeat = (code: ErrorCode): boolean => code !== 'rateLimited';

/** What to tell a player whose connection was lost for good, other than one that never opened. */
export const lostText = (reason: Exclude<LostReason, 'unreachable'>): string =>
  reason === 'replaced'
    ? 'Another tab or window took your seat in this room.'
    : 'Could not get back into the room. Reload this page to try again.';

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

/** The parts of a room state the lobby's text depends on. */
export interface RoomSummary {
  readonly hostSeat: Seat;
  readonly phase: RoomPhase;
  readonly players: readonly PlayerSummary[];
}

/** A player's ready flag between rounds, and whether they are in the round during one. */
function playerStatus(player: PlayerSummary, phase: RoomPhase): string {
  if (!player.connected) {
    return 'reconnecting';
  }
  if (phase === 'playing') {
    return player.inRound ? 'playing' : 'watching';
  }
  return player.ready ? 'ready' : 'not ready';
}

const wins = (tally: number): string => `${tally} ${tally === 1 ? 'win' : 'wins'}`;

/** For example "Seat 2: Sam (host) (you): ready, 1 win". */
export function playerLabel(player: PlayerSummary, room: RoomSummary, mySeat: Seat | null): string {
  const host = player.seat === room.hostSeat ? ' (host)' : '';
  const you = player.seat === mySeat ? ' (you)' : '';
  return `Seat ${player.seat}: ${player.name}${host}${you}: ${playerStatus(player, room.phase)}, ${wins(player.tally)}`;
}

/** A seat whose player dropped sits the round out, so only connected players count towards starting. */
const connectedPlayers = (room: RoomSummary): readonly PlayerSummary[] =>
  room.players.filter((player) => player.connected);

/** The host may start a round from the lobby with at least 2 connected players, every connected one ready. */
export const canStartRound = (room: RoomSummary): boolean => {
  const connected = connectedPlayers(room);
  return room.phase === 'lobby' && connected.length >= 2 && connected.every((player) => player.ready);
};

/** "Sam", "Sam and Jo", "Sam, Jo and Kim". */
function listNames(names: readonly string[]): string {
  const last = names.at(-1) ?? '';
  return names.length <= 1 ? last : `${names.slice(0, -1).join(', ')} and ${last}`;
}

/** The line under the room's buttons: what the round is waiting for, from this player's point of view. */
export function startLine(room: RoomSummary, mySeat: Seat | null): string {
  if (room.phase === 'playing') {
    const me = room.players.find((player) => player.seat === mySeat);
    return me?.inRound === true ? 'The round is on.' : 'A round is on. You play in the next one.';
  }
  if (room.hostSeat !== mySeat) {
    return 'Waiting for the host to start.';
  }
  const connected = connectedPlayers(room);
  if (connected.length < 2) {
    return room.players.length < 2
      ? 'Waiting for another player to join.'
      : 'Waiting for another player to join or reconnect.';
  }
  const notReady = connected
    .filter((player) => !player.ready)
    .map((player) => (player.seat === mySeat ? 'you' : player.name));
  return notReady.length === 0 ? 'Everyone is ready.' : `Waiting for ${listNames(notReady)} to get ready.`;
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
