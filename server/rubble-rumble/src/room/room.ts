import {
  COUNTDOWN_MS,
  IN_ROUND_GRACE_MS,
  LOBBY_GRACE_MS,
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
  forcedPlacement,
  isInRound,
  lockDeadline,
  lockForSeat,
  newRound,
  placeForSeat,
  removeFromRound,
  respawn,
  setAim,
  type ForcedPlacement,
  type Round,
  type RoundPlayer,
  type RoundLockOutcome,
} from './round';

/** A player in the room. `inRound` is not stored: it is derived from `Room.round`. */
export interface RoomPlayer {
  readonly seat: Seat;
  readonly name: string;
  readonly ready: boolean;
  /** Round wins in this room. */
  readonly tally: number;
  /**
   * Takes the seat back with `rejoinRoom`. A new one is drawn at every `welcome`, so it also names
   * the one socket that holds the seat now.
   */
  readonly reconnectToken: string;
  /**
   * The token before `reconnectToken`, or null at create and join. A rejoin whose `welcome` was lost
   * leaves the page holding this one, so it takes the seat back too (once). It does not hold the seat.
   */
  readonly previousToken: string | null;
  /** When the player's connection was lost, in epoch milliseconds; null while they are connected. */
  readonly disconnectedAt: number | null;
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

export type RejoinOutcome =
  | { readonly type: 'rejoined'; readonly room: Room; readonly seat: Seat }
  | { readonly type: 'refused'; readonly code: 'roomNotFound' };

export type LeaveOutcome =
  { readonly type: 'left'; readonly room: Room; readonly roundEnd: RoundEnd | null } | { readonly type: 'emptied' };

export type StartOutcome =
  | { readonly type: 'started'; readonly room: Room }
  | { readonly type: 'refused'; readonly code: Extract<ErrorCode, 'notHost' | 'cannotStart'> };

/** A lock the room took, from the player or forced by the server. */
export interface AcceptedLock {
  readonly type: 'accepted';
  readonly room: Room;
  /** The piece that was locked. */
  readonly pieceIndex: number;
  readonly linesCleared: number;
  readonly board: Board;
  readonly effects: readonly BoardEffect[];
  readonly knockedOut: boolean;
  readonly roundEnd: RoundEnd | null;
}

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
  | AcceptedLock;

/** A lock the server made because the player's deadline passed, with the placement it used. */
export type ForcedLock = AcceptedLock & { readonly placement: ForcedPlacement };

/**
 * Something the room must do at a time, without any message: lock a connected player's piece,
 * knock a dropped player out of the round, or free a dropped player's seat.
 */
export interface RoomDeadline {
  readonly kind: 'forcedLock' | 'knockOut' | 'freeSeat';
  readonly seat: Seat;
  /** In epoch milliseconds. */
  readonly at: number;
}

export type RoomStateMessage = Extract<ServerMessage, { type: 'roomState' }>;

const MIN_PLAYERS_TO_START = 2;

const isTaken = (room: Room, seat: Seat): boolean => room.players.some((player) => player.seat === seat);

export const isConnected = (player: RoomPlayer): boolean => player.disconnectedAt === null;

const playerAt = (room: Room, seat: Seat): RoomPlayer | undefined =>
  room.players.find((player) => player.seat === seat);

/**
 * The seat that `token` takes back: the one whose current socket carries it, or whose previous
 * token it is (a rejoin whose `welcome` never arrived). Undefined when no seat has it.
 */
export const seatOfToken = (room: Room, token: string): Seat | undefined =>
  room.players.find((player) => player.reconnectToken === token || player.previousToken === token)?.seat;

/** The first seat after `seat`, wrapping round to the lowest, among the players that pass `test`. */
function nextSeatAfter(players: readonly RoomPlayer[], seat: Seat, test: (player: RoomPlayer) => boolean): Seat | null {
  const candidates = players.filter((player) => player.seat !== seat && test(player));
  return (candidates.find((player) => player.seat > seat) ?? candidates[0])?.seat ?? null;
}

/**
 * The host passes to a connected player once the host is not one: the next connected seat after
 * the host's. With nobody connected it stays where it is.
 */
function withConnectedHost(room: Room): Room {
  const host = playerAt(room, room.hostSeat);
  if (host !== undefined && isConnected(host)) {
    return room;
  }
  const hostSeat = nextSeatAfter(room.players, room.hostSeat, isConnected);
  return hostSeat === null ? room : { ...room, hostSeat };
}

/** A new room with its creator in seat 1 as host. */
export const createRoom = (code: string, name: string, token: string): Room => ({
  code,
  hostSeat: 1,
  players: [
    { seat: 1, name, ready: false, tally: 0, reconnectToken: token, previousToken: null, disconnectedAt: null },
  ],
  round: null,
});

/**
 * Seats a new player in the lowest free seat, or refuses once every seat is taken (a dropped
 * player's seat stays taken). A late joiner is not in the round. A joiner takes the host from a
 * host who is not connected.
 */
export function joinRoom(room: Room, name: string, token: string): JoinOutcome {
  const seat = SEATS.find((candidate) => !isTaken(room, candidate));
  if (seat === undefined) {
    return { type: 'refused', code: 'roomFull' };
  }
  const joiner: RoomPlayer = {
    seat,
    name,
    ready: false,
    tally: 0,
    reconnectToken: token,
    previousToken: null,
    disconnectedAt: null,
  };
  const players = [...room.players, joiner].sort((a, b) => a.seat - b.seat);
  return { type: 'seated', room: withConnectedHost({ ...room, players }), seat };
}

/**
 * Puts the player whose seat `token` was given for back on it, connected, with `newToken`, which
 * also retires any socket that still held it (a second tab). `token` may be the seat's current
 * token or the one before it, so a rejoin whose `welcome` was lost can be tried again; it then
 * becomes the previous token, and one two rejoins old is refused. A player still in the round has their
 * piece spawn again at `now`. A token no seat carries is `roomNotFound`.
 */
export function rejoinRoom(room: Room, token: string, newToken: string, now: number): RejoinOutcome {
  const seat = seatOfToken(room, token);
  if (seat === undefined) {
    return { type: 'refused', code: 'roomNotFound' };
  }
  const players = room.players.map((player) =>
    player.seat === seat ? { ...player, reconnectToken: newToken, previousToken: token, disconnectedAt: null } : player,
  );
  const round = room.round !== null && isInRound(room.round, seat) ? respawn(room.round, seat, now) : room.round;
  return { type: 'rejoined', room: withConnectedHost({ ...room, players, round }), seat };
}

/**
 * The player's connection was lost at `now`: they keep their seat (and their place in the round)
 * for the grace time, and the host passes on if it was theirs. The same room comes back for a free
 * seat or a player already dropped.
 */
export function dropPlayer(room: Room, seat: Seat, now: number): Room {
  const player = playerAt(room, seat);
  if (player === undefined || !isConnected(player)) {
    return room;
  }
  const players = room.players.map((candidate) =>
    candidate === player ? { ...candidate, disconnectedAt: now } : candidate,
  );
  return withConnectedHost({ ...room, players });
}

/**
 * Drops, at `now`, every connected player whose token is not in `liveTokens`: after an eviction
 * the room is back from storage but its sockets are gone.
 */
export function dropLostConnections(room: Room, liveTokens: ReadonlySet<string>, now: number): Room {
  return room.players
    .filter((player) => isConnected(player) && !liveTokens.has(player.reconnectToken))
    .reduce((dropped, player) => dropPlayer(dropped, player.seat, now), room);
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
  const current = playerAt(room, seat);
  if (current === undefined || current.ready === ready) {
    return room;
  }
  return {
    ...room,
    players: room.players.map((player) => (player.seat === seat ? { ...player, ready } : player)),
  };
}

/**
 * The host starts a round from the lobby once there are 2 connected players and every connected
 * player is ready. The connected players are in the round (a dropped one sits it out), the ready
 * flags go back to false, and the countdown runs from `now`.
 */
export function startRound(room: Room, seat: Seat, seed: number, now: number): StartOutcome {
  if (seat !== room.hostSeat) {
    return { type: 'refused', code: 'notHost' };
  }
  const connected = room.players.filter(isConnected);
  const canStart =
    room.round === null && connected.length >= MIN_PLAYERS_TO_START && connected.every((player) => player.ready);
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
        connected.map((player) => player.seat),
        now + COUNTDOWN_MS,
      ),
    },
  };
}

/** A lock the round took or turned down, as the room sees it: a knockout that leaves one player ends the round. */
function lockOutcomeIn(room: Room, outcome: RoundLockOutcome): LockOutcome {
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

/** One lock from a seat in the round at `now`. */
export function lockInRound(
  room: Room,
  seat: Seat,
  placement: Placement,
  drawBelow: (bound: number) => number,
  now: number,
): LockOutcome {
  return room.round === null
    ? { type: 'ignored' }
    : lockOutcomeIn(room, lockForSeat(room.round, seat, placement, drawBelow, now));
}

/** The server hard-drops the seat's piece from where it spawned and locks it, or null when the seat is not in a round. */
export function forceLockInRound(
  room: Room,
  seat: Seat,
  drawBelow: (bound: number) => number,
  now: number,
): ForcedLock | null {
  const placement = room.round && forcedPlacement(room.round, seat);
  if (!room.round || !placement) {
    return null;
  }
  const outcome = lockOutcomeIn(room, placeForSeat(room.round, seat, placement, drawBelow, now));
  return outcome.type === 'accepted' ? { ...outcome, placement } : null;
}

/**
 * Takes a seat out of the round, as a knockout: a dropped player whose in-round grace has passed.
 * They keep the seat and the tally. The same room comes back for a seat not in a round.
 */
export function knockOut(room: Room, seat: Seat): { readonly room: Room; readonly roundEnd: RoundEnd | null } {
  if (room.round === null || !isInRound(room.round, seat)) {
    return { room, roundEnd: null };
  }
  return settleRound({ ...room, round: removeFromRound(room.round, seat) });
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
 * host leaves, the next connected seat after theirs becomes host, or with nobody connected the next
 * taken one, wrapping round to the lowest. The last player out empties the room. Leaving a free
 * seat returns the same room.
 */
export function leaveRoom(room: Room, seat: Seat): LeaveOutcome {
  if (!isTaken(room, seat)) {
    return { type: 'left', room, roundEnd: null };
  }
  const players = room.players.filter((player) => player.seat !== seat);
  if (players.length === 0) {
    return { type: 'emptied' };
  }
  const round = room.round !== null && isInRound(room.round, seat) ? removeFromRound(room.round, seat) : room.round;
  const nextHost = nextSeatAfter(players, seat, isConnected) ?? nextSeatAfter(players, seat, () => true) ?? seat;
  const hostSeat = seat === room.hostSeat ? nextHost : room.hostSeat;
  return { type: 'left', ...settleRound({ ...room, hostSeat, players, round }) };
}

/** Every deadline the room has now: one per player at most. */
function deadlines(room: Room): readonly RoomDeadline[] {
  return room.players.flatMap((player): readonly RoomDeadline[] => {
    const inRound = room.round?.players.find((candidate) => candidate.seat === player.seat);
    const { seat, disconnectedAt } = player;
    if (disconnectedAt === null) {
      return inRound === undefined ? [] : [{ kind: 'forcedLock', seat, at: lockDeadline(inRound) }];
    }
    return [
      inRound === undefined
        ? { kind: 'freeSeat', seat, at: disconnectedAt + LOBBY_GRACE_MS }
        : { kind: 'knockOut', seat, at: disconnectedAt + IN_ROUND_GRACE_MS },
    ];
  });
}

/**
 * Whether the room needs the silent-socket sweep: a round is on, or a seat is dropped. Otherwise
 * nobody is waiting on a lost connection being noticed, so an idle lobby need not wake for it.
 */
export const needsSweep = (room: Room | null): boolean =>
  room !== null && (room.round !== null || room.players.some((player) => !isConnected(player)));

/**
 * What storage may hold: a room of the current shape, or an older one that lacks some of its fields.
 */
export interface StoredRoom {
  readonly players: readonly Partial<RoomPlayer>[];
  readonly round: (Omit<Partial<Round>, 'players'> & { readonly players?: readonly Partial<RoundPlayer>[] }) | null;
}

const isNumber = (value: number | undefined): boolean => typeof value === 'number';

/**
 * True when a stored room has the fields this version needs: every player has `reconnectToken`,
 * `previousToken` and `disconnectedAt`, and a round has `startsAt` and, for each player, `linesCleared`
 * and `spawnedAt`. A room from an older version does not, and is not loaded.
 */
export function isCurrentRoom(stored: StoredRoom): stored is Room {
  const playersOk = stored.players.every(
    (player) =>
      typeof player.reconnectToken === 'string' &&
      (player.previousToken === null || typeof player.previousToken === 'string') &&
      (player.disconnectedAt === null || isNumber(player.disconnectedAt)),
  );
  const { round } = stored;
  const roundOk =
    round === null ||
    (isNumber(round.startsAt) &&
      round.players !== undefined &&
      round.players.every((player) => isNumber(player.linesCleared) && isNumber(player.spawnedAt)));
  return playersOk && roundOk;
}

/**
 * The room's earliest deadline, or null when it has none. A dropped player's lock deadline is
 * paused (their piece spawns again when they rejoin); their seat is freed only once they are out
 * of the round, which their knock-out deadline sees to first.
 */
export function nextDeadline(room: Room): RoomDeadline | null {
  return deadlines(room).reduce<RoomDeadline | null>(
    (earliest, deadline) => (earliest === null || deadline.at < earliest.at ? deadline : earliest),
    null,
  );
}

const summaryOf = (room: Room, player: RoomPlayer): PlayerSummary => ({
  seat: player.seat,
  name: player.name,
  ready: player.ready,
  tally: player.tally,
  inRound: room.round !== null && isInRound(room.round, player.seat),
  connected: isConnected(player),
});

export const roomStateMessage = (room: Room): RoomStateMessage => ({
  type: 'roomState',
  roomCode: room.code,
  hostSeat: room.hostSeat,
  phase: room.round === null ? 'lobby' : 'playing',
  players: room.players.map((player) => summaryOf(room, player)),
});
