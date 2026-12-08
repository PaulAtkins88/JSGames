import {
  MAX_SEATS,
  type PlayerSummary,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';

/** One room: who sits where and who is host. Immutable; every change returns a new room. */
export interface Room {
  readonly code: string;
  readonly hostSeat: Seat;
  /** In seat order. */
  readonly players: readonly PlayerSummary[];
}

export type JoinOutcome =
  | { readonly type: 'seated'; readonly room: Room; readonly seat: Seat }
  | { readonly type: 'refused'; readonly code: 'roomFull' };

export type LeaveOutcome = { readonly type: 'left'; readonly room: Room } | { readonly type: 'emptied' };

export type RoomStateMessage = Extract<ServerMessage, { type: 'roomState' }>;

const SEATS: readonly Seat[] = [1, 2, 3, 4, 5, 6];

const isTaken = (room: Room, seat: Seat): boolean => room.players.some((player) => player.seat === seat);

/** A new room with its creator in seat 1 as host. */
export const createRoom = (code: string, name: string): Room => ({
  code,
  hostSeat: 1,
  players: [{ seat: 1, name }],
});

/** Seats a new player in the lowest free seat, or refuses once every seat is taken. */
export function joinRoom(room: Room, name: string): JoinOutcome {
  const seat = SEATS.find((candidate) => !isTaken(room, candidate));
  if (room.players.length >= MAX_SEATS || seat === undefined) {
    return { type: 'refused', code: 'roomFull' };
  }
  const players = [...room.players, { seat, name }].sort((a, b) => a.seat - b.seat);
  return { type: 'seated', room: { ...room, players }, seat };
}

/**
 * Frees a seat. When the host leaves, the next taken seat after theirs becomes host, wrapping round
 * to the lowest. The last player out empties the room. Leaving a free seat changes nothing.
 */
export function leaveRoom(room: Room, seat: Seat): LeaveOutcome {
  const players = room.players.filter((player) => player.seat !== seat);
  const first = players[0];
  if (first === undefined) {
    return { type: 'emptied' };
  }
  if (seat !== room.hostSeat) {
    return { type: 'left', room: { ...room, players } };
  }
  const nextHost = players.find((player) => player.seat > seat) ?? first;
  return { type: 'left', room: { ...room, hostSeat: nextHost.seat, players } };
}

/** The room with only the given seats left in it, or null when none of its seats are. */
export function keepSeats(room: Room, seats: ReadonlySet<Seat>): Room | null {
  let kept: Room = room;
  for (const { seat } of room.players) {
    if (seats.has(seat)) {
      continue;
    }
    const outcome = leaveRoom(kept, seat);
    if (outcome.type === 'emptied') {
      return null;
    }
    kept = outcome.room;
  }
  return kept;
}

export const roomStateMessage = (room: Room): RoomStateMessage => ({
  type: 'roomState',
  roomCode: room.code,
  hostSeat: room.hostSeat,
  players: room.players,
});
