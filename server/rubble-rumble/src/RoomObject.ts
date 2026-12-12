import { DurableObject } from 'cloudflare:workers';
import {
  PING_TEXT,
  PONG_TEXT,
  REPLACED_CLOSE_CODE,
  encodeMessage,
  type ServerMessage,
} from '../../../rubble-rumble/src/protocol/messages';
import {
  closeWithError,
  handleDisconnect,
  handleLostConnections,
  handleMessage,
  holdsSeat,
  isRecipient,
  runDeadlines,
  type Broadcast,
  type RoomChange,
  type ServerContext,
  type SocketState,
} from './room/connection';
import { fullBucket, takeToken, type Bucket } from './gate/tokenBucket';
import {
  HEARTBEAT_SWEEP_MS,
  MESSAGE_BUCKET,
  earliest,
  firstMessageDeadline,
  overdueReason,
  tokenFromBytes,
} from './room/limits';
import { isCurrentRoom, needsSweep, nextDeadline, type Room, type StoredRoom } from './room/room';
import type { Env } from './worker';

/** What each socket carries through hibernation. */
interface SocketAttachment {
  readonly roomCode: string;
  readonly socket: SocketState;
  /** Epoch milliseconds. */
  readonly openedAt: number;
  readonly lastMessageAt: number | null;
  readonly bucket: Bucket;
}

/** Headers the Worker sets on the upgrade it forwards here, replacing any the client sent. */
export const ROOM_CODE_HEADER = 'X-Room-Code';
export const ROOM_INTENT_HEADER = 'X-Room-Intent';
export type RoomIntent = 'create' | 'join';

const ROOM_KEY = 'room';
/** When the heartbeat sweep is next due, kept beside the room so a wake from hibernation still knows. */
const SWEEP_KEY = 'sweepAt';
const NORMAL_CLOSURE = 1000;
const LEFT: SocketState = { kind: 'left' };

/** A uint32 from the runtime's secure random source, for round seeds and rubble gap columns. */
const drawUint32 = (): number => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;

const drawToken = (): string => tokenFromBytes(crypto.getRandomValues(new Uint8Array(16)));

const contextAt = (now: number): ServerContext => ({ now, drawUint32, drawToken });

/**
 * Only this class writes attachments, so the runtime's untyped value is always one of ours. This is
 * the one place the `any` from `deserializeAttachment` is given a type.
 */
function attachmentOf(ws: WebSocket): SocketAttachment | null {
  const attachment: SocketAttachment | null = ws.deserializeAttachment();
  return attachment;
}

/** A socket may already be closing; one bad socket must not stop a broadcast. */
function send(ws: WebSocket, message: ServerMessage): void {
  try {
    ws.send(encodeMessage(message));
  } catch {
    // Already closed: its close event tidies up.
  }
}

function close(ws: WebSocket, code = NORMAL_CLOSURE, reason = ''): void {
  try {
    ws.close(code, reason);
  } catch {
    // Already closed.
  }
}

/** The socket holds nothing from here on, so no later event for it can touch the room. */
function release(ws: WebSocket, attachment: SocketAttachment): void {
  try {
    ws.serializeAttachment({ ...attachment, socket: LEFT } satisfies SocketAttachment);
  } catch {
    // A socket that is already gone has no attachment to change.
  }
}

/**
 * One room, named by its code. A thin adapter: the rules are in `room/`, and this class only stores
 * the room, keeps the sockets (with the Hibernation API, so an idle room costs nothing, and pings
 * answered without waking it), keeps one alarm at the earliest deadline, and carries out the
 * outcomes the rules return. Every event first carries out the deadlines already due, so the
 * outcome never depends on how late the alarm runs.
 */
export class RoomObject extends DurableObject<Env> {
  private room: Room | null = null;
  private sweepAt: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_TEXT, PONG_TEXT));
    void ctx.blockConcurrencyWhile(() => this.load());
  }

  /**
   * Storage outlives an eviction but sockets do not, so a connected seat with no live socket is a
   * player whose connection was lost now: they get the grace time from here. After hibernation the
   * sockets are still here and nothing changes.
   */
  private async load(): Promise<void> {
    const now = Date.now();
    const found = (await this.ctx.storage.get<StoredRoom>(ROOM_KEY)) ?? null;
    // A room stored by an older version lacks fields this one needs: it is cleared, not loaded.
    const stored = found !== null && isCurrentRoom(found) ? found : null;
    if (found !== null && stored === null) {
      await this.ctx.storage.deleteAll();
    }
    this.room = stored;
    this.sweepAt = (await this.ctx.storage.get<number>(SWEEP_KEY)) ?? null;
    if (stored !== null) {
      const live = new Set<string>();
      for (const { attachment } of this.openSockets()) {
        if (attachment.socket.kind === 'seated') {
          live.add(attachment.socket.token);
        }
      }
      await this.apply(handleLostConnections(stored, live, now));
    }
    await this.settle(now);
  }

  override async fetch(request: Request): Promise<Response> {
    const roomCode = request.headers.get(ROOM_CODE_HEADER);
    const intent = request.headers.get(ROOM_INTENT_HEADER);
    if (roomCode === null || (intent !== 'create' && intent !== 'join')) {
      return new Response(null, { status: 400 });
    }
    if (intent === 'create' && (this.room !== null || this.openSockets().length > 0)) {
      return new Response(null, { status: 409 });
    }
    const now = Date.now();
    await this.runDue(now);
    if (intent === 'join' && this.room === null) {
      // No socket is accepted: the Worker answers the page and counts a failed join.
      await this.settle(now);
      return new Response(null, { status: 404 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const attachment: SocketAttachment = {
      roomCode,
      socket: { kind: intent === 'create' ? 'creating' : 'joining' },
      openedAt: now,
      lastMessageAt: null,
      bucket: fullBucket(MESSAGE_BUCKET, now),
    };
    server.serializeAttachment(attachment);
    await this.settle(now);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const attachment = attachmentOf(ws);
    if (attachment === null) {
      close(ws);
      return;
    }
    const now = Date.now();
    await this.runDue(now);
    const taken = takeToken(attachment.bucket, MESSAGE_BUCKET, now);
    const outcome = !taken.granted
      ? closeWithError(this.room, attachment.socket, 'rateLimited', now)
      : handleMessage(
          this.room,
          attachment.roomCode,
          attachment.socket,
          typeof message === 'string' ? message : null,
          contextAt(now),
        );
    ws.serializeAttachment({
      ...attachment,
      socket: outcome.socket,
      lastMessageAt: now,
      bucket: taken.bucket,
    } satisfies SocketAttachment);
    for (const reply of outcome.replies) {
      send(ws, reply);
    }
    await this.apply(outcome);
    if (outcome.close) {
      close(ws);
    }
    await this.settle(now);
  }

  override webSocketClose(ws: WebSocket): Promise<void> {
    return this.lost(ws);
  }

  override webSocketError(ws: WebSocket): Promise<void> {
    return this.lost(ws);
  }

  /** Runs at the earliest deadline: due deadlines, then sockets that never spoke or, when a sweep is due, went silent. */
  override async alarm(): Promise<void> {
    const now = Date.now();
    await this.runDue(now);
    const sweep = this.sweepAt !== null && this.sweepAt <= now;
    for (const { ws, attachment } of this.openSockets()) {
      const reason = overdueReason(
        { ...attachment, lastPongAt: this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? null },
        now,
      );
      if (reason === 'noFirstMessage' || (reason === 'silent' && sweep)) {
        await this.disconnect(ws, attachment, now);
      }
    }
    if (sweep) {
      await this.setSweepAt(null);
    }
    await this.settle(now);
  }

  /** The socket closed or failed: a player on it is dropped (and keeps the seat for the grace time). */
  private async lost(ws: WebSocket): Promise<void> {
    const now = Date.now();
    await this.runDue(now);
    const attachment = attachmentOf(ws);
    if (attachment !== null) {
      await this.disconnect(ws, attachment, now);
    } else {
      close(ws);
    }
    await this.settle(now);
  }

  /** Releases the socket first, so a second event for it cannot drop the player again, then closes it. */
  private async disconnect(ws: WebSocket, attachment: SocketAttachment, now: number): Promise<void> {
    release(ws, attachment);
    await this.apply(handleDisconnect(this.room, attachment.socket, now));
    close(ws);
  }

  private runDue(now: number): Promise<void> {
    return this.apply(runDeadlines(this.room, now, drawUint32));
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
      this.sweepAt = null;
    } else {
      await this.ctx.storage.put(ROOM_KEY, room);
    }
  }

  /** After every event: close sockets that no longer hold their seat, then set the alarm. */
  private async settle(now: number): Promise<void> {
    this.closeReplaced();
    await this.schedule(now);
  }

  /**
   * A seated socket whose seat now has another token was replaced by a rejoin (a second tab, say):
   * it is closed with `REPLACED_CLOSE_CODE` so its page does not try to rejoin. One whose seat is gone is just closed.
   */
  private closeReplaced(): void {
    for (const { ws, attachment } of this.openSockets()) {
      const { socket } = attachment;
      if (socket.kind === 'seated' && !holdsSeat(this.room, socket)) {
        release(ws, attachment);
        const taken = this.room?.players.some((player) => player.seat === socket.seat) ?? false;
        if (taken) {
          close(ws, REPLACED_CLOSE_CODE, 'replaced');
        } else {
          close(ws);
        }
      }
    }
  }

  /**
   * One alarm at the earliest of the room's deadlines, the first-message deadlines and, while a
   * socket is open and the room has a round on or a dropped seat (`needsSweep`), the heartbeat
   * sweep. An idle lobby is not woken for it. No alarm at all when there is nothing to wait for.
   */
  private async schedule(now: number): Promise<void> {
    const open = this.openSockets();
    const sweeping = open.length > 0 && needsSweep(this.room);
    if (sweeping && this.sweepAt === null) {
      await this.setSweepAt(now + HEARTBEAT_SWEEP_MS);
    } else if (!sweeping && this.sweepAt !== null) {
      await this.setSweepAt(null);
    }
    const next = earliest([
      this.room === null ? null : (nextDeadline(this.room)?.at ?? null),
      ...open.map(({ attachment }) => firstMessageDeadline(attachment)),
      this.sweepAt,
    ]);
    const current = await this.ctx.storage.getAlarm();
    if (next === null) {
      if (current !== null) {
        await this.ctx.storage.deleteAlarm();
      }
    } else if (current !== next) {
      await this.ctx.storage.setAlarm(next);
    }
  }

  private async setSweepAt(sweepAt: number | null): Promise<void> {
    this.sweepAt = sweepAt;
    if (sweepAt === null) {
      await this.ctx.storage.delete(SWEEP_KEY);
    } else {
      await this.ctx.storage.put(SWEEP_KEY, sweepAt);
    }
  }

  /** Every socket that has not left, with its attachment. */
  private openSockets(): readonly { readonly ws: WebSocket; readonly attachment: SocketAttachment }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const attachment = attachmentOf(ws);
      return attachment === null || attachment.socket.kind === 'left' ? [] : [{ ws, attachment }];
    });
  }

  /** Sends each broadcast in order to every socket that holds its seat, to the ones each names. */
  private broadcast(room: Room, broadcasts: readonly Broadcast[]): void {
    for (const { message, to } of broadcasts) {
      for (const { ws, attachment } of this.openSockets()) {
        const { socket } = attachment;
        if (socket.kind === 'seated' && holdsSeat(room, socket) && isRecipient(to, socket.seat)) {
          send(ws, message);
        }
      }
    }
  }
}
