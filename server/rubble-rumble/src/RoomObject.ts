import { DurableObject } from 'cloudflare:workers';
import { encodeMessage, type Seat, type ServerMessage } from '../../../rubble-rumble/src/protocol/messages';
import {
  handleDisconnect,
  handleMessage,
  isRecipient,
  type Broadcast,
  type RoomChange,
  type SocketState,
} from './room/connection';
import { keepSeats, type Room } from './room/room';
import type { Env } from './worker';

/** What each socket carries through hibernation. Cleared (null) once its player has left. */
interface SocketAttachment {
  readonly roomCode: string;
  readonly socket: SocketState;
}

/** Headers the Worker sets on the upgrade it forwards here, replacing any the client sent. */
export const ROOM_CODE_HEADER = 'X-Room-Code';
export const ROOM_INTENT_HEADER = 'X-Room-Intent';
export type RoomIntent = 'create' | 'join';

const ROOM_KEY = 'room';
const NORMAL_CLOSURE = 1000;

/** A uint32 from the runtime's secure random source, for round seeds and rubble gap columns. */
const drawUint32 = (): number => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;

/**
 * Only this class writes attachments, so the runtime's untyped value is always one of ours. This is
 * the one place the `any` from `deserializeAttachment` is given a type.
 */
function attachmentOf(ws: WebSocket): SocketAttachment | null {
  const attachment: SocketAttachment | null = ws.deserializeAttachment();
  return attachment;
}

/** The seat this socket holds, or null while it has none. */
function seatOf(ws: WebSocket): Seat | null {
  const socket = attachmentOf(ws)?.socket;
  return socket?.kind === 'seated' ? socket.seat : null;
}

/** A socket may already be closing; one bad socket must not stop a broadcast. */
function send(ws: WebSocket, message: ServerMessage): void {
  try {
    ws.send(encodeMessage(message));
  } catch {
    // Already closed: its close event tidies up.
  }
}

function close(ws: WebSocket): void {
  try {
    ws.close(NORMAL_CLOSURE);
  } catch {
    // Already closed.
  }
}

/**
 * One room, named by its code. A thin adapter: the rules are in `room/`, and this class only stores
 * the room, keeps the sockets (with the Hibernation API, so an idle room costs nothing) and carries
 * out the outcomes the rules return.
 */
export class RoomObject extends DurableObject<Env> {
  private room: Room | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => this.load());
  }

  /**
   * Storage outlives an eviction but sockets do not, so a stored seat with no live socket is a
   * player who has gone. After hibernation the sockets are still here and every seat stays.
   */
  private async load(): Promise<void> {
    const stored = await this.ctx.storage.get<Room>(ROOM_KEY);
    if (stored === undefined) {
      return;
    }
    this.room = stored;
    await this.save(keepSeats(stored, this.liveSeats()));
  }

  override async fetch(request: Request): Promise<Response> {
    const roomCode = request.headers.get(ROOM_CODE_HEADER);
    const intent = request.headers.get(ROOM_INTENT_HEADER);
    if (roomCode === null || (intent !== 'create' && intent !== 'join')) {
      return new Response(null, { status: 400 });
    }
    if (intent === 'create' && (this.room !== null || this.ctx.getWebSockets().length > 0)) {
      return new Response(null, { status: 409 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const attachment: SocketAttachment = { roomCode, socket: { kind: intent === 'create' ? 'creating' : 'joining' } };
    server.serializeAttachment(attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const attachment = attachmentOf(ws);
    if (attachment === null) {
      close(ws);
      return;
    }
    const outcome = handleMessage(
      this.room,
      attachment.roomCode,
      attachment.socket,
      typeof message === 'string' ? message : null,
      drawUint32,
    );
    if (outcome.socket !== attachment.socket) {
      ws.serializeAttachment({ ...attachment, socket: outcome.socket } satisfies SocketAttachment);
    }
    for (const reply of outcome.replies) {
      send(ws, reply);
    }
    await this.apply(outcome);
    if (outcome.close) {
      close(ws);
    }
  }

  override webSocketClose(ws: WebSocket): Promise<void> {
    return this.drop(ws);
  }

  override webSocketError(ws: WebSocket): Promise<void> {
    return this.drop(ws);
  }

  /** The socket closed or failed: its player leaves, and the close is answered. */
  private async drop(ws: WebSocket): Promise<void> {
    await this.leave(ws);
    close(ws);
  }

  /** The player on this socket leaves. The attachment is cleared first so a second event cannot free the seat again. */
  private async leave(ws: WebSocket): Promise<void> {
    const attachment = attachmentOf(ws);
    if (attachment === null) {
      return;
    }
    try {
      ws.serializeAttachment(null);
    } catch {
      // A socket that is already gone has no attachment to clear.
    }
    await this.apply(handleDisconnect(this.room, attachment.socket));
  }

  private async apply(change: RoomChange): Promise<void> {
    await this.save(change.room);
    if (change.room !== null) {
      this.broadcast(change.room, change.broadcasts);
    }
  }

  private async save(room: Room | null): Promise<void> {
    if (room === this.room) {
      return;
    }
    this.room = room;
    if (room === null) {
      await this.ctx.storage.deleteAll();
    } else {
      await this.ctx.storage.put(ROOM_KEY, room);
    }
  }

  /** Sends each broadcast in order to every seated socket that is still in the room, to the ones each names. */
  private broadcast(room: Room, broadcasts: readonly Broadcast[]): void {
    const seats = new Set(room.players.map((player) => player.seat));
    for (const { message, to } of broadcasts) {
      for (const ws of this.ctx.getWebSockets()) {
        const seat = seatOf(ws);
        if (seat !== null && seats.has(seat) && isRecipient(to, seat)) {
          send(ws, message);
        }
      }
    }
  }

  private liveSeats(): ReadonlySet<Seat> {
    const seats = new Set<Seat>();
    for (const ws of this.ctx.getWebSockets()) {
      const seat = seatOf(ws);
      if (seat !== null) {
        seats.add(seat);
      }
    }
    return seats;
  }
}
