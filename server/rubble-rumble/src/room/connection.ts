import {
  decodeClientMessage,
  type ErrorCode,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';
import { createRoom, joinRoom, leaveRoom, type Room } from './room';

/**
 * Where one socket is up to. The Worker opens a socket to create or to join a room, and its first
 * message must do that; after that it holds a seat until it closes.
 */
export type SocketState =
  { readonly kind: 'creating' } | { readonly kind: 'joining' } | { readonly kind: 'seated'; readonly seat: Seat };

/** What happened to the room. `room` is the same object when nothing changed, and null when there is none. */
export interface RoomChange {
  readonly room: Room | null;
  /** Send the new `roomState` to every seated socket. */
  readonly broadcastRoomState: boolean;
}

/** What one message on one socket does. */
export interface ConnectionOutcome extends RoomChange {
  readonly socket: SocketState;
  /** Messages for this socket only, in order, before any broadcast. */
  readonly replies: readonly ServerMessage[];
  /** Close this socket once the replies are sent. */
  readonly close: boolean;
}

/** An error for this socket. A socket that has no seat yet is closed after it; a seated one stays. */
const refuse = (room: Room | null, socket: SocketState, code: ErrorCode): ConnectionOutcome => ({
  room,
  socket,
  replies: [{ type: 'error', code }],
  broadcastRoomState: false,
  close: socket.kind !== 'seated',
});

const seated = (room: Room, seat: Seat): ConnectionOutcome => ({
  room,
  socket: { kind: 'seated', seat },
  replies: [{ type: 'welcome', roomCode: room.code, seat }],
  broadcastRoomState: true,
  close: false,
});

/**
 * Handles one frame from one socket on the room object whose code is `roomCode`. `text` is null for
 * a binary frame, which the protocol never uses.
 */
export function handleMessage(
  room: Room | null,
  roomCode: string,
  socket: SocketState,
  text: string | null,
): ConnectionOutcome {
  const decoded = text === null ? null : decodeClientMessage(text);
  if (decoded === null) {
    return refuse(room, socket, 'invalidMessage');
  }
  if (!decoded.ok) {
    return refuse(room, socket, decoded.code);
  }
  const { message } = decoded;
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
    return { room, broadcastRoomState: false };
  }
  const left = leaveRoom(room, socket.seat);
  return left.type === 'emptied'
    ? { room: null, broadcastRoomState: false }
    : { room: left.room, broadcastRoomState: true };
}
