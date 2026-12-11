import {
  SEATS,
  type BoardEffect,
  type ErrorCode,
  type LockRejection,
  type PlayerSummary,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';
import type { Board } from '../../../../rubble-rumble/src/rules/cells';
import type { Placement } from '../../../../rubble-rumble/src/rules/placement';
import {
  cycleBankInRound,
  fireCharge,
  isInRound,
  lockForSeat,
  newRound,
  removeFromRound,
  setAim,
  type Round,
} from './round';

/** A player in the room. `inRound` is not stored: it is derived from `Room.round`. */
export interface RoomPlayer {
  readonly seat: Seat;
  readonly name: string;
  readonly ready: boolean;
  /** Round wins in this room. */
  readonly tally: number;
}

/**
 * One room: who sits where, who is host, and the round in progress. Immutable; every change returns
 * a new room. The phase is derived: no round is the lobby, a round is `playing`.
 */
export interface Room {
  readonly code: string;
  readonly hostSeat: Seat;
  /** In seat order. */
  readonly players: readonly RoomPlayer[];
  readonly round: Round | null;
}

/** A round that has just ended. `winner` is the last player standing, or null when nobody was left in it. */
export interface RoundEnd {
  readonly winner: Seat | null;
}

export type JoinOutcome =
  | { readonly type: 'seated'; readonly room: Room; readonly seat: Seat }
  | { readonly type: 'refused'; readonly code: 'roomFull' };

export type LeaveOutcome =
  { readonly type: 'left'; readonly room: Room; readonly roundEnd: RoundEnd | null } | { readonly type: 'emptied' };

export type StartOutcome =
  | { readonly type: 'started'; readonly room: Room }
  | { readonly type: 'refused'; readonly code: Extract<ErrorCode, 'notHost' | 'cannotStart'> };

export type LockOutcome =
  /** No round, or the seat is not in it: the caller ignores the message (a lock can race the end of a round). */
  | { readonly type: 'ignored' }
  | {
      readonly type: 'rejected';
      readonly reason: LockRejection;
      /** The piece the server expects next. */
      readonly pieceIndex: number;
      /** The server's board, unchanged. */
      readonly board: Board;
    }
  | {
      readonly type: 'accepted';
      readonly room: Room;
      /** The piece that was locked. */
      readonly pieceIndex: number;
      readonly linesCleared: number;
      readonly board: Board;
      readonly effects: readonly BoardEffect[];
      readonly knockedOut: boolean;
      readonly roundEnd: RoundEnd | null;
    };

export type RoomStateMessage = Extract<ServerMessage, { type: 'roomState' }>;

const MIN_PLAYERS_TO_START = 2;

const isTaken = (room: Room, seat: Seat): boolean => room.players.some((player) => player.seat === seat);

/** A new room with its creator in seat 1 as host. */
export const createRoom = (code: string, name: string): Room => ({
  code,
  hostSeat: 1,
  players: [{ seat: 1, name, ready: false, tally: 0 }],
  round: null,
});

/** Seats a new player in the lowest free seat, or refuses once every seat is taken. A late joiner is not in the round. */
export function joinRoom(room: Room, name: string): JoinOutcome {
  const seat = SEATS.find((candidate) => !isTaken(room, candidate));
  if (seat === undefined) {
    return { type: 'refused', code: 'roomFull' };
  }
  const players = [...room.players, { seat, name, ready: false, tally: 0 }].sort((a, b) => a.seat - b.seat);
  return { type: 'seated', room: { ...room, players }, seat };
}

/**
 * Ends the round when 0 or 1 players are left in it: the last one standing wins a tally point. A
 * room with no round, or a round that goes on, comes back as it was.
 */
function settleRound(room: Room): { readonly room: Room; readonly roundEnd: RoundEnd | null } {
  if (room.round === null || room.round.players.length > 1) {
    return { room, roundEnd: null };
  }
  const winner = room.round.players[0]?.seat ?? null;
  const players = room.players.map((player) =>
    player.seat === winner ? { ...player, tally: player.tally + 1 } : player,
  );
  return { room: { ...room, players, round: null }, roundEnd: { winner } };
}

/** Marks a player ready or not, in any phase. The same room comes back when nothing changes. */
export function setReady(room: Room, seat: Seat, ready: boolean): Room {
  const current = room.players.find((player) => player.seat === seat);
  if (current === undefined || current.ready === ready) {
    return room;
  }
  return {
    ...room,
    players: room.players.map((player) => (player.seat === seat ? { ...player, ready } : player)),
  };
}

/**
 * The host starts a round from the lobby once there are 2 players and every one of them is ready.
 * Everyone seated is in the round, and the ready flags go back to false.
 */
export function startRound(room: Room, seat: Seat, seed: number): StartOutcome {
  if (seat !== room.hostSeat) {
    return { type: 'refused', code: 'notHost' };
  }
  const canStart =
    room.round === null && room.players.length >= MIN_PLAYERS_TO_START && room.players.every((player) => player.ready);
  if (!canStart) {
    return { type: 'refused', code: 'cannotStart' };
  }
  return {
    type: 'started',
    room: {
      ...room,
      players: room.players.map((player) => ({ ...player, ready: false })),
      round: newRound(
        seed,
        room.players.map((player) => player.seat),
      ),
    },
  };
}

/** One lock from a seat in the round. A knockout that leaves one player ends the round with that player winning. */
export function lockInRound(
  room: Room,
  seat: Seat,
  placement: Placement,
  drawBelow: (bound: number) => number,
): LockOutcome {
  if (room.round === null) {
    return { type: 'ignored' };
  }
  const outcome = lockForSeat(room.round, seat, placement, drawBelow);
  switch (outcome.type) {
    case 'notInRound':
      return { type: 'ignored' };
    case 'rejected':
      return outcome;
    case 'accepted': {
      const settled = settleRound({ ...room, round: outcome.round });
      return {
        type: 'accepted',
        room: settled.room,
        pieceIndex: outcome.pieceIndex,
        linesCleared: outcome.linesCleared,
        board: outcome.board,
        effects: outcome.effects,
        knockedOut: outcome.knockedOut,
        roundEnd: settled.roundEnd,
      };
    }
  }
}

/** Aims a player in the round at another. The same room comes back when there is no round or nothing changes. */
export function aimInRound(room: Room, seat: Seat, target: Seat): Room {
  if (room.round === null) {
    return room;
  }
  const round = setAim(room.round, seat, target);
  return round === room.round ? room : { ...room, round };
}

/** Fires the front charge of a player's bank. The same room comes back when there is no round or nothing changes. */
export function fireInRound(room: Room, seat: Seat, at: 'aim' | 'self'): Room {
  if (room.round === null) {
    return room;
  }
  const round = fireCharge(room.round, seat, at);
  return round === room.round ? room : { ...room, round };
}

/** Moves the front charge of a player's bank to the back. The same room comes back when nothing changes. */
export function cycleInRound(room: Room, seat: Seat): Room {
  if (room.round === null) {
    return room;
  }
  const round = cycleBankInRound(room.round, seat);
  return round === room.round ? room : { ...room, round };
}

/**
 * Frees a seat, which also takes it out of the round (leaving counts as being knocked out). When the
 * host leaves, the next taken seat after theirs becomes host, wrapping round to the lowest. The last
 * player out empties the room. Leaving a free seat returns the same room.
 */
export function leaveRoom(room: Room, seat: Seat): LeaveOutcome {
  if (!isTaken(room, seat)) {
    return { type: 'left', room, roundEnd: null };
  }
  const players = room.players.filter((player) => player.seat !== seat);
  const first = players[0];
  if (first === undefined) {
    return { type: 'emptied' };
  }
  const round = room.round !== null && isInRound(room.round, seat) ? removeFromRound(room.round, seat) : room.round;
  const nextHost = players.find((player) => player.seat > seat) ?? first;
  const hostSeat = seat === room.hostSeat ? nextHost.seat : room.hostSeat;
  return { type: 'left', ...settleRound({ ...room, hostSeat, players, round }) };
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

const summaryOf = (room: Room, { seat, name, ready, tally }: RoomPlayer): PlayerSummary => ({
  seat,
  name,
  ready,
  tally,
  inRound: room.round !== null && isInRound(room.round, seat),
});

export const roomStateMessage = (room: Room): RoomStateMessage => ({
  type: 'roomState',
  roomCode: room.code,
  hostSeat: room.hostSeat,
  phase: room.round === null ? 'lobby' : 'playing',
  players: room.players.map((player) => summaryOf(room, player)),
});
