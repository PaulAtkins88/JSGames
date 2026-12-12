import { type ClientMessage, type Seat, type ServerMessage } from '../protocol/messages';
import { openRoom, type RoomClient } from '../lobby/roomClient';
import {
  afterClose,
  endsSession,
  freesSeatOnError,
  rejoinMessage,
  rejoinsAfterError,
  type LostReason,
} from './reconnect';

export type RoomState = Extract<ServerMessage, { type: 'roomState' }>;

/** The messages the board plays a round from. The lobby passes them on to the board's `RoundListener`. */
export type RoundMessage = Extract<
  ServerMessage,
  {
    type:
      | 'roomState'
      | 'roundStarting'
      | 'lockAccepted'
      | 'forcedLock'
      | 'lockRejected'
      | 'roundSnapshot'
      | 'boardChanged'
      | 'aimChanged'
      | 'incoming'
      | 'bankChanged'
      | 'echoChanged'
      | 'leechMissed'
      | 'roundOver';
  }
>;

/** The board's side of an online round. `main.ts` implements it; the lobby calls it. */
export interface RoundListener {
  readonly onRoundMessage: (message: RoundMessage, session: RoomSession) => void;
  /** The connection dropped and the page is trying to rejoin (`reconnecting`), or has the room again (`connected`). */
  readonly onConnection: (state: 'reconnecting' | 'connected') => void;
  /** The player left the room or lost the connection for good. */
  readonly onLeaveRoom: () => void;
}

export interface RoomSessionHandlers {
  readonly onMessage: (message: ServerMessage) => void;
  /** The connection dropped without being asked to, and the session is about to try to rejoin. */
  readonly onReconnecting: () => void;
  /** The session gave up: it will not reconnect again. Not called after a closing error, or for a close you asked for. */
  readonly onLost: (reason: LostReason) => void;
}

/** Where a session starts: the room path (`new` or a code) and the first message to send there. */
export interface RoomEntry {
  readonly path: string;
  readonly message: ClientMessage;
}

/**
 * One player's place in a room across connections: the seat, the latest room state and the
 * reconnect token. When a socket drops it rejoins the same room with the token (the delays are
 * `RECONNECT_DELAYS_MS`), so the page keeps one session for the life of a seat. A closing error
 * closes the session itself, after passing the error on.
 */
export class RoomSession {
  readonly #serverUrl: string;
  readonly #handlers: RoomSessionHandlers;
  #client: RoomClient;
  #seat: Seat | null = null;
  #room: RoomState | null = null;
  #roomCode: string | null = null;
  #reconnectToken: string | null = null;
  #failedAttempts = 0;
  #retryTimer: number | undefined;
  #finished = false;

  constructor(serverUrl: string, entry: RoomEntry, handlers: RoomSessionHandlers) {
    this.#serverUrl = serverUrl;
    this.#handlers = handlers;
    // A page load that rejoins already knows the seat to take back, so it retries too.
    if (entry.message.type === 'rejoinRoom') {
      this.#roomCode = entry.message.roomCode;
      this.#reconnectToken = entry.message.reconnectToken;
    }
    this.#client = this.#open(entry);
  }

  #open(entry: RoomEntry): RoomClient {
    return openRoom(`${this.#serverUrl}/rooms/${entry.path}`, entry.message, {
      onMessage: (message) => this.#receive(message),
      onClose: (closeCode) => this.#afterClose(closeCode),
    });
  }

  #receive(message: ServerMessage): void {
    if (message.type === 'welcome') {
      this.#seat = message.seat;
      this.#roomCode = message.roomCode;
      this.#reconnectToken = message.reconnectToken;
      this.#failedAttempts = 0;
    } else if (message.type === 'roomState') {
      this.#room = message;
    }
    const hasToken = this.#reconnectToken !== null;
    if (message.type === 'error' && rejoinsAfterError(message.code, hasToken)) {
      // Not passed on: the close that follows is handled like a drop, and the page shows "Reconnecting...".
      return;
    }
    const ends = message.type === 'error' && endsSession(message.code, hasToken);
    if (message.type === 'error' && freesSeatOnError(message.code, hasToken, this.#seat !== null)) {
      // Closing alone would keep the seat for the grace time.
      this.send({ type: 'leave' });
    }
    this.#handlers.onMessage(message);
    if (ends) {
      this.close();
    }
  }

  #afterClose(closeCode: number): void {
    const next = afterClose(closeCode, this.#reconnectToken !== null, this.#failedAttempts);
    if (next.kind === 'lost') {
      this.#finished = true;
      this.#handlers.onLost(next.reason);
      return;
    }
    this.#failedAttempts += 1;
    this.#handlers.onReconnecting();
    this.#retryTimer = window.setTimeout(() => {
      if (!this.#finished && this.#roomCode !== null && this.#reconnectToken !== null) {
        this.#client = this.#open({
          path: this.#roomCode,
          message: rejoinMessage(this.#roomCode, this.#reconnectToken),
        });
      }
    }, next.delayMs);
  }

  /** This player's seat, once the server has sent `welcome`. */
  get seat(): Seat | null {
    return this.#seat;
  }

  /** The latest room state, or null before the first one. */
  get room(): RoomState | null {
    return this.#room;
  }

  /** True when the session holds a token to take its seat back with. */
  get canRejoin(): boolean {
    return this.#reconnectToken !== null;
  }

  send(message: ClientMessage): void {
    this.#client.send(message);
  }

  /** Frees the seat at once: tells the room server, then closes. Closing alone keeps the seat for the grace time. */
  leave(): void {
    this.send({ type: 'leave' });
    this.close();
  }

  close(): void {
    this.#finished = true;
    window.clearTimeout(this.#retryTimer);
    this.#client.close();
  }
}
