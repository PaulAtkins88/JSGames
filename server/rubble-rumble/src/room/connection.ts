import {
  COUNTDOWN_MS,
  decodeClientMessage,
  type ClientMessage,
  type ErrorCode,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';
import { encodeBoard } from '../../../../rubble-rumble/src/protocol/boardRows';
import {
  createRoom,
  joinRoom,
  leaveRoom,
  lockInRound,
  roomStateMessage,
  setReady,
  startRound,
  type Room,
  type RoundEnd,
} from './room';

/**
 * Where one socket is up to. The Worker opens a socket to create or to join a room, and its first
 * message must do that; after that it holds a seat until it closes.
 */
export type SocketState =
  { readonly kind: 'creating' } | { readonly kind: 'joining' } | { readonly kind: 'seated'; readonly seat: Seat };

/** A message for every seated socket except the `except` seat (null to skip nobody). */
export interface Broadcast {
  readonly message: ServerMessage;
  readonly except: Seat | null;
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
  /** Close this socket once the replies are sent. */
  readonly close: boolean;
}

const toAll = (message: ServerMessage): Broadcast => ({ message, except: null });

/** `roomState` after a change, led by `roundOver` when that change ended the round. */
function afterChange(room: Room, roundEnd: RoundEnd | null): readonly Broadcast[] {
  const state = toAll(roomStateMessage(room));
  return roundEnd === null ? [state] : [toAll({ type: 'roundOver', winner: roundEnd.winner }), state];
}

/** An error for this socket. A socket that has no seat yet is closed after it; a seated one stays. */
const refuse = (room: Room | null, socket: SocketState, code: ErrorCode): ConnectionOutcome => ({
  room,
  socket,
  replies: [{ type: 'error', code }],
  broadcasts: [],
  close: socket.kind !== 'seated',
});

const seated = (room: Room, seat: Seat): ConnectionOutcome => ({
  room,
  socket: { kind: 'seated', seat },
  replies: [{ type: 'welcome', roomCode: room.code, seat }],
  broadcasts: [toAll(roomStateMessage(room))],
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

/** What one `lock` message from a seated socket does. */
function lockOutcome(
  room: Room,
  socket: SocketState,
  seat: Seat,
  message: Extract<ClientMessage, { type: 'lock' }>,
): ConnectionOutcome {
  const locked = lockInRound(room, seat, message);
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
    case 'accepted': {
      const boardChanged: Broadcast = {
        message: { type: 'boardChanged', seat, board: encodeBoard(locked.board) },
        except: seat,
      };
      return {
        ...changed(socket, locked.room, [
          boardChanged,
          ...(locked.knockedOut ? afterChange(locked.room, locked.roundEnd) : []),
        ]),
        replies: [
          { type: 'lockAccepted', pieceIndex: locked.pieceIndex, linesCleared: locked.linesCleared, effects: [] },
        ],
      };
    }
  }
}

/** What a message from a socket that holds a seat does. */
function handleSeated(
  room: Room,
  socket: SocketState & { readonly kind: 'seated' },
  message: ClientMessage,
  drawSeed: () => number,
): ConnectionOutcome {
  const { seat } = socket;
  switch (message.type) {
    case 'setReady': {
      const next = setReady(room, seat, message.ready);
      return changed(socket, next, next === room ? [] : [toAll(roomStateMessage(next))]);
    }
    case 'startRound': {
      const seed = drawSeed();
      const started = startRound(room, seat, seed);
      if (started.type === 'refused') {
        return refuse(room, socket, started.code);
      }
      return changed(socket, started.room, [
        toAll({ type: 'roundStarting', seed, countdownMs: COUNTDOWN_MS }),
        toAll(roomStateMessage(started.room)),
      ]);
    }
    case 'lock':
      return lockOutcome(room, socket, seat, message);
    case 'createRoom':
    case 'joinRoom':
      return refuse(room, socket, 'invalidMessage');
  }
}

/**
 * Handles one frame from one socket on the room object whose code is `roomCode`. `text` is null for
 * a binary frame, which the protocol never uses. `drawSeed` gives a uint32 for a new round's seed.
 */
export function handleMessage(
  room: Room | null,
  roomCode: string,
  socket: SocketState,
  text: string | null,
  drawSeed: () => number,
): ConnectionOutcome {
  const decoded = text === null ? null : decodeClientMessage(text);
  if (decoded === null) {
    return refuse(room, socket, 'invalidMessage');
  }
  if (!decoded.ok) {
    return refuse(room, socket, decoded.code);
  }
  const { message } = decoded;
  if (socket.kind === 'seated') {
    return room === null ? refuse(room, socket, 'invalidMessage') : handleSeated(room, socket, message, drawSeed);
  }
  if (socket.kind === 'creating' && message.type === 'createRoom' && room === null) {
    return seated(createRoom(roomCode, message.playerName), 1);
  }
  if (socket.kind === 'joining' && message.type === 'joinRoom') {
    if (room === null || message.roomCode !== roomCode) {
      return refuse(room, socket, 'roomNotFound');
    }
    const joined = joinRoom(room, message.playerName);
    return joined.type === 'seated' ? seated(joined.room, joined.seat) : refuse(room, socket, joined.code);
  }
  return refuse(room, socket, 'invalidMessage');
}

/** A socket closed or failed: a seated player leaves the room, and the rest hear about it. */
export function handleDisconnect(room: Room | null, socket: SocketState): RoomChange {
  if (room === null || socket.kind !== 'seated') {
    return { room, broadcasts: [] };
  }
  const left = leaveRoom(room, socket.seat);
  if (left.type === 'emptied') {
    return { room: null, broadcasts: [] };
  }
  return { room: left.room, broadcasts: left.room === room ? [] : afterChange(left.room, left.roundEnd) };
}
