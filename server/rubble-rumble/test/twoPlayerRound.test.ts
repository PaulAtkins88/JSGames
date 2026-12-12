import { resolve } from 'node:path';
import { unstable_startWorker as startWorker } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeBoard } from '../../../rubble-rumble/src/protocol/boardRows';
import {
  COUNTDOWN_MS,
  PING_TEXT,
  PONG_TEXT,
  PROTOCOL_VERSION,
  decodeServerMessage,
  encodeMessage,
  type ClientMessage,
  type Seat,
  type ServerMessage,
} from '../../../rubble-rumble/src/protocol/messages';
import { pieceAt } from '../../../rubble-rumble/src/rules/bag';
import { createBoard, type Board } from '../../../rubble-rumble/src/rules/cells';
import { lockAndClear } from '../../../rubble-rumble/src/rules/lock';
import { spawnPiece } from '../../../src/shared/blocks/piece';
import { MIN_PIECE_MS } from '../src/room/round';
import { dropAtSpawn } from './spawnDrops';

/**
 * Two clients play one whole round against the real Worker, run locally by wrangler (no account, no
 * network beyond localhost). Seat 1 creates the room, seat 2 joins, seat 2 stacks pieces in the
 * middle until it is knocked out, and seat 1 wins. Then seat 2 loses its connection and rejoins
 * with its reconnect token.
 */

const ALLOWED_ORIGIN = 'http://localhost:5173';
const STEP_TIMEOUT_MS = 10_000;
const WORKER_START_TIMEOUT_MS = 90_000;
const TEST_TIMEOUT_MS = 60_000;
const WRANGLER_CONFIG = resolve(import.meta.dirname, '../wrangler.jsonc');

type MessageOf<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;
type Worker = Awaited<ReturnType<typeof startWorker>>;

const pause = (ms: number): Promise<void> => new Promise((wake) => setTimeout(wake, ms));

const isOfType = <T extends ServerMessage['type']>(
  message: ServerMessage | undefined,
  type: T,
): message is MessageOf<T> => message?.type === type;

/** One WebSocket client that keeps every message in order and waits for the next one with a clear failure. */
class Client {
  private readonly inbox: ServerMessage[] = [];
  private readonly seen: string[] = [];
  private waiter: (() => void) | null = null;
  /** How many heartbeat answers have come: they are not protocol messages. */
  pongs = 0;

  private constructor(
    readonly label: string,
    private readonly socket: WebSocket,
  ) {
    socket.addEventListener('message', (event) => {
      const text = String(event.data);
      if (text === PONG_TEXT) {
        this.pongs += 1;
        this.waiter?.();
        return;
      }
      const message = decodeServerMessage(text);
      this.seen.push(text);
      if (message === null) {
        throw new Error(`${label} received a message it does not understand: ${text}`);
      }
      this.inbox.push(message);
      this.waiter?.();
    });
  }

  static async connect(label: string, url: URL): Promise<Client> {
    const socket = new WebSocket(url, { headers: { Origin: ALLOWED_ORIGIN } });
    const client = new Client(label, socket);
    await new Promise<void>((resolveOpen, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label} could not open ${url} in time`)), STEP_TIMEOUT_MS);
      socket.addEventListener('open', () => {
        clearTimeout(timer);
        resolveOpen();
      });
      socket.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error(`${label} failed to connect to ${url}`));
      });
    });
    return client;
  }

  send(message: ClientMessage): void {
    this.socket.send(encodeMessage(message));
  }

  ping(): void {
    this.socket.send(PING_TEXT);
  }

  /** Waits for the socket to close, as the server closes it or after `close()`. */
  async closed(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) {
      return;
    }
    await new Promise<void>((resolveClosed, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.label} did not close in time`)), STEP_TIMEOUT_MS);
      this.socket.addEventListener('close', () => {
        clearTimeout(timer);
        resolveClosed();
      });
    });
  }

  /** Waits until `count` pongs have come. */
  async pongsReach(count: number): Promise<void> {
    const deadline = Date.now() + STEP_TIMEOUT_MS;
    while (this.pongs < count) {
      if (Date.now() > deadline) {
        throw new Error(`${this.label} waited ${STEP_TIMEOUT_MS} ms for a pong`);
      }
      await pause(20);
    }
  }

  /** The next message, which must be of this type: a different one fails the test with what has arrived. */
  async next<T extends ServerMessage['type']>(type: T): Promise<MessageOf<T>> {
    const deadline = Date.now() + STEP_TIMEOUT_MS;
    while (this.inbox.length === 0) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(
          `${this.label} waited ${STEP_TIMEOUT_MS} ms for ${type}. Received so far: ${this.seen.join(' ')}`,
        );
      }
      await new Promise<void>((wake) => {
        const timer = setTimeout(wake, remaining);
        this.waiter = () => {
          clearTimeout(timer);
          wake();
        };
      });
      this.waiter = null;
    }
    const message = this.inbox.shift();
    if (!isOfType(message, type)) {
      throw new Error(`${this.label} expected ${type} but got ${JSON.stringify(message)}. All: ${this.seen.join(' ')}`);
    }
    return message;
  }

  close(): void {
    this.socket.close();
  }
}

const joinRoom = (roomCode: string) => ({
  type: 'joinRoom' as const,
  protocolVersion: PROTOCOL_VERSION,
  playerName: 'Bea',
  roomCode,
});

describe('two players play one round against the local room server', () => {
  let worker: Worker;
  const clients: Client[] = [];

  beforeAll(async () => {
    process.env.WRANGLER_SEND_METRICS = 'false';
    worker = await startWorker({
      config: WRANGLER_CONFIG,
      dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: 'error' },
    });
    await worker.ready;
  }, WORKER_START_TIMEOUT_MS);

  afterAll(async () => {
    for (const client of clients) {
      client.close();
    }
    await worker.dispose();
  });

  const connect = async (label: string, path: string): Promise<Client> => {
    const url = new URL(path, await worker.url);
    url.protocol = 'ws:';
    const client = await Client.connect(label, url);
    clients.push(client);
    return client;
  };

  it(
    'runs lobby, start, a rejected lock, a knockout and the end of the round',
    async () => {
      // Seat 1 creates the room.
      const host = await connect('seat 1', '/rooms/new');
      host.send({ type: 'createRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'Ann' });
      const hostWelcome = await host.next('welcome');
      expect(hostWelcome.seat).toBe(1);
      expect((await host.next('roomState')).players).toHaveLength(1);

      // Seat 2 joins with the code from welcome.
      const guest = await connect('seat 2', `/rooms/${hostWelcome.roomCode}`);
      guest.send(joinRoom(hostWelcome.roomCode));
      const guestWelcome = await guest.next('welcome');
      expect(guestWelcome).toMatchObject({ type: 'welcome', roomCode: hostWelcome.roomCode, seat: 2 });
      expect((await guest.next('roomState')).players).toHaveLength(2);
      expect((await host.next('roomState')).players).toHaveLength(2);

      // Only the host starts, and only once everyone is ready.
      guest.send({ type: 'startRound' });
      expect(await guest.next('error')).toEqual({ type: 'error', code: 'notHost' });
      guest.send({ type: 'setReady', ready: true });
      host.send({ type: 'setReady', ready: true });
      for (const client of [host, guest]) {
        await client.next('roomState');
        const everyone = await client.next('roomState');
        expect(everyone.players.map((player) => player.ready)).toEqual([true, true]);
      }

      host.send({ type: 'startRound' });
      const hostStart = await host.next('roundStarting');
      const guestStart = await guest.next('roundStarting');
      expect(guestStart).toEqual(hostStart);
      expect(hostStart.countdownMs).toBe(COUNTDOWN_MS);
      for (const client of [host, guest]) {
        const state = await client.next('roomState');
        expect(state.phase).toBe('playing');
        expect(state.players.map((player) => [player.inRound, player.ready])).toEqual([
          [true, false],
          [true, false],
        ]);
      }
      // Each player is told who they aim at: the seat after their own.
      expect(await host.next('aimChanged')).toEqual({ type: 'aimChanged', seat: 2 });
      expect(await guest.next('aimChanged')).toEqual({ type: 'aimChanged', seat: 1 });

      // A lock during the countdown is too soon.
      const { seed } = hostStart;
      host.send({ type: 'lock', pieceIndex: 0, rotation: 0, row: 0, col: 0 });
      expect(await host.next('lockRejected')).toMatchObject({ pieceIndex: 0, reason: 'tooSoon' });
      // Piece 0 spawns when the countdown ends, and the time floor runs from there.
      await pause(COUNTDOWN_MS + MIN_PIECE_MS);

      // Seat 1 locks the wrong piece and is given the server's board and next piece.
      host.send({ type: 'lock', pieceIndex: 4, rotation: 0, row: 0, col: 0 });
      expect(await host.next('lockRejected')).toEqual({
        type: 'lockRejected',
        pieceIndex: 0,
        reason: 'wrongPiece',
        board: encodeBoard(createBoard()),
      });

      // Seat 2 hard-drops every piece at its spawn point until the next one cannot spawn.
      let board: Board = createBoard();
      let pieceIndex = 0;
      for (let knockedOut = false; !knockedOut; pieceIndex += 1) {
        const placement = dropAtSpawn(board, seed, pieceIndex);
        if (placement === null) {
          throw new Error(`the test lost track of the server: piece ${pieceIndex} cannot spawn`);
        }
        guest.send({ type: 'lock', ...placement });
        const accepted = await guest.next('lockAccepted');
        const locked = lockAndClear(board, { name: pieceAt(seed, pieceIndex), ...placement });
        board = locked.board;
        expect(accepted).toEqual({
          type: 'lockAccepted',
          pieceIndex,
          linesCleared: locked.linesCleared,
          effects: [],
        });
        const seen = await host.next('boardChanged');
        expect(seen).toEqual({ type: 'boardChanged', seat: 2 satisfies Seat, board: encodeBoard(board) });
        knockedOut = spawnPiece(board, pieceAt(seed, pieceIndex + 1)) === null;
        // No piece locks sooner than the time floor after the one before.
        await pause(MIN_PIECE_MS + 30);
      }
      expect(pieceIndex).toBeGreaterThan(1);

      // The round is over: seat 1 won and its tally is 1.
      for (const client of [host, guest]) {
        expect(await client.next('roundOver')).toEqual({ type: 'roundOver', winner: 1 });
        const state = await client.next('roomState');
        expect(state.phase).toBe('lobby');
        expect(state.players.map((player) => [player.seat, player.tally, player.inRound])).toEqual([
          [1, 1, false],
          [2, 0, false],
        ]);
      }

      // The heartbeat is answered without a protocol message.
      guest.ping();
      await guest.pongsReach(1);

      // Seat 2 loses its connection: it keeps the seat, shown as not connected.
      guest.close();
      await guest.closed();
      expect((await host.next('roomState')).players.map((player) => [player.seat, player.connected])).toEqual([
        [1, true],
        [2, false],
      ]);

      // It rejoins with its token and gets the seat back, with a new token.
      const back = await connect('seat 2 again', `/rooms/${hostWelcome.roomCode}`);
      back.send({
        type: 'rejoinRoom',
        protocolVersion: PROTOCOL_VERSION,
        roomCode: hostWelcome.roomCode,
        reconnectToken: guestWelcome.reconnectToken,
      });
      const rejoined = await back.next('welcome');
      expect(rejoined).toMatchObject({ seat: 2 });
      expect(rejoined.reconnectToken).not.toBe(guestWelcome.reconnectToken);
      for (const client of [host, back]) {
        expect((await client.next('roomState')).players.map((player) => player.connected)).toEqual([true, true]);
      }
    },
    TEST_TIMEOUT_MS,
  );
});
