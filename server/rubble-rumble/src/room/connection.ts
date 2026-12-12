import {
  COUNTDOWN_MS,
  MAX_MESSAGE_LENGTH,
  decodeClientMessage,
  type ClientMessage,
  type ErrorCode,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';
import { encodeBoard } from '../../../../rubble-rumble/src/protocol/boardRows';
import { leechFindsNothing, type Round } from './round';
import {
  aimInRound,
  createRoom,
  cycleInRound,
  dropLostConnections,
  dropPlayer,
  fireInRound,
  forceLockInRound,
  joinRoom,
  knockOut,
  leaveRoom,
  lockInRound,
  nextDeadline,
  rejoinRoom,
  roomStateMessage,
  setReady,
  startRound,
  type AcceptedLock,
  type Room,
  type RoundEnd,
} from './room';

/**
 * Where one socket is up to. The Worker opens a socket to create or to join a room, and its first
 * message must do that; after that it holds a seat, named by the seat's reconnect token at the time,
 * until it closes or another socket takes the seat with that token. A socket that has left, or was
 * replaced or refused, holds nothing.
 */
export type SocketState =
  | { readonly kind: 'creating' }
  | { readonly kind: 'joining' }
  | { readonly kind: 'seated'; readonly seat: Seat; readonly token: string }
  | { readonly kind: 'left' };

/** What the rules need from the world: the time, and secure randomness. */
export interface ServerContext {
  /** Epoch milliseconds. */
  readonly now: number;
  /** A uint32 from a secure random source, for round seeds and rubble gap columns. */
  readonly drawUint32: () => number;
  /** A fresh reconnect token. */
  readonly drawToken: () => string;
}

/** Which seated sockets hear a broadcast. */
export type Recipients =
  | { readonly kind: 'everyone' }
  | { readonly kind: 'allBut'; readonly seat: Seat }
  | { readonly kind: 'only'; readonly seat: Seat };

/** A message for the seated sockets its recipients name. */
export interface Broadcast {
  readonly message: ServerMessage;
  readonly to: Recipients;
}

/** Whether the socket at `seat` hears a broadcast to `recipients`. */
export function isRecipient(recipients: Recipients, seat: Seat): boolean {
  switch (recipients.kind) {
    case 'everyone':
      return true;
    case 'allBut':
      return seat !== recipients.seat;
    case 'only':
      return seat === recipients.seat;
  }
}

/** What happened to the room. `room` is the same object when nothing changed, and null when there is none. */
export interface RoomChange {
  readonly room: Room | null;
  /** Sent in order to every seated socket, after this socket's `replies`. */
  readonly broadcasts: readonly Broadcast[];
}

/** What one message on one socket does. */
export interface ConnectionOutcome extends RoomChange {
  readonly socket: SocketState;
  /** Messages for this socket only, in order, before any broadcast. */
  readonly replies: readonly ServerMessage[];
  /** Close this socket once the replies are sent. A socket closed here never holds a seat. */
  readonly close: boolean;
}

const LEFT: SocketState = { kind: 'left' };

/**
 * Whether a seated socket still holds its seat: the seat's token is still the one it was given. A
 * socket replaced by a rejoin, or whose seat was freed, does not.
 */
export function holdsSeat(room: Room | null, socket: SocketState): boolean {
  if (room === null || socket.kind !== 'seated') {
    return false;
  }
  return room.players.some((player) => player.seat === socket.seat && player.reconnectToken === socket.token);
}

const toAll = (message: ServerMessage): Broadcast => ({ message, to: { kind: 'everyone' } });

const toOnly = (seat: Seat, message: ServerMessage): Broadcast => ({ message, to: { kind: 'only', seat } });

const sameContents = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * What changed in each player's aim, incoming, bank and Echo between two rounds, as messages for that player
 * only, in seat order. A player who was not in `before` gets their aim, any incoming and a ready Echo as new. No
 * round after means the round is over: nothing is sent.
 */
export function roundChanges(before: Round | null, after: Round | null): readonly Broadcast[] {
  if (after === null) {
    return [];
  }
  return after.players.flatMap((player) => {
    const was = before?.players.find((candidate) => candidate.seat === player.seat);
    const changes: Broadcast[] = [];
    if (player.aim !== null && player.aim !== was?.aim) {
      changes.push(toOnly(player.seat, { type: 'aimChanged', seat: player.aim }));
    }
    if (player.incoming !== (was?.incoming ?? 0) || !sameContents(player.incomingCharges, was?.incomingCharges ?? [])) {
      changes.push(toOnly(player.seat, { type: 'incoming', rows: player.incoming, charges: player.incomingCharges }));
    }
    if (!sameContents(player.bank, was?.bank ?? [])) {
      changes.push(toOnly(player.seat, { type: 'bankChanged', bank: player.bank }));
    }
    if (player.echo !== (was?.echo ?? false)) {
      changes.push(toOnly(player.seat, { type: 'echoChanged', armed: player.echo }));
    }
    return changes;
  });
}

/** `roomState` after a change, led by `roundOver` when that change ended the round. */
function afterChange(room: Room, roundEnd: RoundEnd | null): readonly Broadcast[] {
  const state = toAll(roomStateMessage(room));
  return roundEnd === null ? [state] : [toAll({ type: 'roundOver', winner: roundEnd.winner }), state];
}

/**
 * The round in progress for a player who has just joined or rejoined it: `roundSnapshot`, then the
 * board of every other player in the round. Nothing in the lobby.
 */
export function roundSnapshot(room: Room, seat: Seat, now: number): readonly Broadcast[] {
  const { round } = room;
  if (round === null) {
    return [];
  }
  const own = round.players.find((player) => player.seat === seat);
  const snapshot = toOnly(seat, {
    type: 'roundSnapshot',
    seed: round.seed,
    startsInMs: Math.min(COUNTDOWN_MS, Math.max(0, round.startsAt - now)),
    own:
      own === undefined
        ? null
        : {
            pieceIndex: own.nextPieceIndex,
            linesCleared: own.linesCleared,
            board: encodeBoard(own.board),
            bank: own.bank,
            incoming: own.incoming,
            incomingCharges: own.incomingCharges,
            echo: own.echo,
            aim: own.aim,
          },
  });
  const boards = round.players
    .filter((player) => player !== own)
    .map((player) => toOnly(seat, { type: 'boardChanged', seat: player.seat, board: encodeBoard(player.board) }));
  return [snapshot, ...boards];
}

/** An error for this socket. A socket that has no seat yet is closed after it; a seated one stays. */
const refuse = (room: Room | null, socket: SocketState, code: ErrorCode): ConnectionOutcome => ({
  room,
  socket: socket.kind === 'seated' ? socket : LEFT,
  replies: [{ type: 'error', code }],
  broadcasts: [],
  close: socket.kind !== 'seated',
});

/**
 * An error, then the socket is closed whatever it holds: a seated player is dropped (and keeps
 * their seat for the grace time) as if the connection had been lost.
 */
export function closeWithError(
  room: Room | null,
  socket: SocketState,
  code: ErrorCode,
  now: number,
): ConnectionOutcome {
  return {
    ...handleDisconnect(room, socket, now),
    socket: LEFT,
    replies: [{ type: 'error', code }],
    close: true,
  };
}

/** A socket newly on `seat` with `token`: `welcome` for it, `roomState` for everyone, and the round for it if one is on. */
const seated = (room: Room, seat: Seat, token: string, now: number): ConnectionOutcome => ({
  room,
  socket: { kind: 'seated', seat, token },
  replies: [{ type: 'welcome', roomCode: room.code, seat, reconnectToken: token }],
  broadcasts: [toAll(roomStateMessage(room)), ...roundSnapshot(room, seat, now)],
  close: false,
});

/** A seated socket's change to the room: no replies, and everyone hears the broadcasts. */
const changed = (socket: SocketState, room: Room, broadcasts: readonly Broadcast[]): ConnectionOutcome => ({
  room,
  socket,
  replies: [],
  broadcasts,
  close: false,
});

/** What everyone else hears after a lock the room took from `seat`: the board, the round's changes and any knockout. */
function lockBroadcasts(before: Room, seat: Seat, locked: AcceptedLock): readonly Broadcast[] {
  const boardChanged: Broadcast = {
    message: { type: 'boardChanged', seat, board: encodeBoard(locked.board) },
    to: { kind: 'allBut', seat },
  };
  return [
    boardChanged,
    ...roundChanges(before.round, locked.room.round),
    ...(locked.knockedOut ? afterChange(locked.room, locked.roundEnd) : []),
  ];
}

/** What one `lock` message from a seated socket does. */
function lockOutcome(
  room: Room,
  socket: SocketState,
  seat: Seat,
  message: Extract<ClientMessage, { type: 'lock' }>,
  context: ServerContext,
): ConnectionOutcome {
  const locked = lockInRound(room, seat, message, (bound) => context.drawUint32() % bound, context.now);
  switch (locked.type) {
    case 'ignored':
      return changed(socket, room, []);
    case 'rejected':
      return {
        ...changed(socket, room, []),
        replies: [
          {
            type: 'lockRejected',
            pieceIndex: locked.pieceIndex,
            reason: locked.reason,
            board: encodeBoard(locked.board),
          },
        ],
      };
    case 'accepted':
      return {
        ...changed(socket, locked.room, lockBroadcasts(room, seat, locked)),
        replies: [
          {
            type: 'lockAccepted',
            pieceIndex: locked.pieceIndex,
            linesCleared: locked.linesCleared,
            effects: locked.effects,
          },
        ],
      };
  }
}

/** What a message from a socket that holds a seat does. */
function handleSeated(
  room: Room,
  socket: SocketState & { readonly kind: 'seated' },
  message: ClientMessage,
  context: ServerContext,
): ConnectionOutcome {
  const { seat } = socket;
  switch (message.type) {
    case 'setReady': {
      const next = setReady(room, seat, message.ready);
      return changed(socket, next, next === room ? [] : [toAll(roomStateMessage(next))]);
    }
    case 'startRound': {
      const seed = context.drawUint32();
      const started = startRound(room, seat, seed, context.now);
      if (started.type === 'refused') {
        return refuse(room, socket, started.code);
      }
      return changed(socket, started.room, [
        toAll({ type: 'roundStarting', seed, countdownMs: COUNTDOWN_MS }),
        toAll(roomStateMessage(started.room)),
        ...roundChanges(null, started.room.round),
      ]);
    }
    case 'lock':
      return lockOutcome(room, socket, seat, message, context);
    case 'aim': {
      const next = aimInRound(room, seat, message.seat);
      return changed(socket, next, roundChanges(room.round, next.round));
    }
    case 'fireCharge': {
      if (room.round !== null && leechFindsNothing(room.round, seat, message.at)) {
        return { room, socket, replies: [{ type: 'leechMissed' }], broadcasts: [], close: false };
      }
      const next = fireInRound(room, seat, message.at);
      return changed(socket, next, roundChanges(room.round, next.round));
    }
    case 'cycleBank': {
      const next = cycleInRound(room, seat);
      return changed(socket, next, roundChanges(room.round, next.round));
    }
    case 'leave':
      return { ...freeSeat(room, seat), socket: LEFT, replies: [], close: true };
    case 'createRoom':
    case 'joinRoom':
    case 'rejoinRoom':
      return refuse(room, socket, 'invalidMessage');
  }
}

/** The seat is freed, and the rest hear about it. */
function freeSeat(room: Room, seat: Seat): RoomChange {
  const left = leaveRoom(room, seat);
  if (left.type === 'emptied') {
    return { room: null, broadcasts: [] };
  }
  if (left.room === room) {
    return { room, broadcasts: [] };
  }
  return {
    room: left.room,
    // Aim changes first, as after a lock, so the page moves its aim before it dims the leaver's board.
    broadcasts: [...roundChanges(room.round, left.room.round), ...afterChange(left.room, left.roundEnd)],
  };
}

/** The first message on a socket to the join route: `joinRoom` or `rejoinRoom`. */
function handleJoining(
  room: Room | null,
  roomCode: string,
  socket: SocketState,
  message: Extract<ClientMessage, { type: 'joinRoom' | 'rejoinRoom' }>,
  context: ServerContext,
): ConnectionOutcome {
  if (room === null || message.roomCode !== roomCode) {
    return refuse(room, socket, 'roomNotFound');
  }
  const token = context.drawToken();
  if (message.type === 'joinRoom') {
    const joined = joinRoom(room, message.playerName, token);
    return joined.type === 'seated'
      ? seated(joined.room, joined.seat, token, context.now)
      : refuse(room, socket, joined.code);
  }
  const rejoined = rejoinRoom(room, message.reconnectToken, token, context.now);
  return rejoined.type === 'rejoined'
    ? seated(rejoined.room, rejoined.seat, token, context.now)
    : refuse(room, socket, rejoined.code);
}

/**
 * Handles one frame from one socket on the room object whose code is `roomCode`. `text` is null for
 * a binary frame, which the protocol never uses: that, or a frame over `MAX_MESSAGE_LENGTH`, closes
 * the socket whatever it holds.
 */
export function handleMessage(
  room: Room | null,
  roomCode: string,
  socket: SocketState,
  text: string | null,
  context: ServerContext,
): ConnectionOutcome {
  if (text === null || text.length > MAX_MESSAGE_LENGTH) {
    return closeWithError(room, socket, 'invalidMessage', context.now);
  }
  if (socket.kind === 'left' || (socket.kind === 'seated' && !holdsSeat(room, socket))) {
    // It left, or was replaced by a rejoin, or its seat is gone: it has nothing left to say.
    return { room, socket: LEFT, replies: [], broadcasts: [], close: true };
  }
  const decoded = decodeClientMessage(text);
  if (!decoded.ok) {
    return refuse(room, socket, decoded.code);
  }
  const { message } = decoded;
  if (socket.kind === 'seated' && room !== null) {
    return handleSeated(room, socket, message, context);
  }
  if (socket.kind === 'creating' && message.type === 'createRoom' && room === null) {
    const token = context.drawToken();
    return seated(createRoom(roomCode, message.playerName, token), 1, token, context.now);
  }
  if (socket.kind === 'joining' && (message.type === 'joinRoom' || message.type === 'rejoinRoom')) {
    return handleJoining(room, roomCode, socket, message, context);
  }
  return refuse(room, socket, 'invalidMessage');
}

/**
 * A socket closed or failed at `now`. A socket that still holds its seat drops its player, who keeps
 * the seat for the grace time; any other socket changes nothing.
 */
export function handleDisconnect(room: Room | null, socket: SocketState, now: number): RoomChange {
  if (room === null || socket.kind !== 'seated' || !holdsSeat(room, socket)) {
    return { room, broadcasts: [] };
  }
  const dropped = dropPlayer(room, socket.seat, now);
  return { room: dropped, broadcasts: dropped === room ? [] : [toAll(roomStateMessage(dropped))] };
}

/**
 * The room is back from storage after an eviction at `now`: every connected player whose token no
 * live socket carries is dropped, and the sockets still here hear about it.
 */
export function handleLostConnections(room: Room, liveTokens: ReadonlySet<string>, now: number): RoomChange {
  const dropped = dropLostConnections(room, liveTokens, now);
  return { room: dropped, broadcasts: dropped === room ? [] : [toAll(roomStateMessage(dropped))] };
}

/** The most deadlines one call works through, so a fault in the rules can never spin. */
const MAX_DEADLINES_PER_RUN = 64;

/**
 * Carries out every deadline due by `now`, earliest first: forced locks (the player hears
 * `forcedLock`), knock-outs after the in-round grace, and seats freed after the lobby grace.
 */
export function runDeadlines(room: Room | null, now: number, drawUint32: () => number): RoomChange {
  let current = room;
  const broadcasts: Broadcast[] = [];
  for (let run = 0; current !== null && run < MAX_DEADLINES_PER_RUN; run += 1) {
    const due = nextDeadline(current);
    if (due === null || due.at > now) {
      break;
    }
    const change = carryOut(current, due.kind, due.seat, now, drawUint32);
    current = change.room;
    broadcasts.push(...change.broadcasts);
  }
  return { room: current, broadcasts };
}

function carryOut(
  room: Room,
  kind: 'forcedLock' | 'knockOut' | 'freeSeat',
  seat: Seat,
  now: number,
  drawUint32: () => number,
): RoomChange {
  switch (kind) {
    case 'forcedLock': {
      const forced = forceLockInRound(room, seat, (bound) => drawUint32() % bound, now);
      if (forced !== null) {
        const { pieceIndex, linesCleared, effects, placement } = forced;
        const { rotation, row, col } = placement;
        return {
          room: forced.room,
          broadcasts: [
            toOnly(seat, { type: 'forcedLock', pieceIndex, rotation, row, col, linesCleared, effects }),
            ...lockBroadcasts(room, seat, forced),
          ],
        };
      }
      // A piece with no room to spawn is never left in a round; should one be, it is a knockout.
      return knockOutChange(room, seat);
    }
    case 'knockOut':
      return knockOutChange(room, seat);
    case 'freeSeat':
      return freeSeat(room, seat);
  }
}

function knockOutChange(room: Room, seat: Seat): RoomChange {
  const out = knockOut(room, seat);
  return {
    room: out.room,
    broadcasts: [...roundChanges(room.round, out.room.round), ...afterChange(out.room, out.roundEnd)],
  };
}
