import { isClosingError, type ClientMessage, type Seat, type ServerMessage } from '../protocol/messages';
import { openRoom, type RoomClient } from '../lobby/roomClient';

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
  /** The player left the room or lost the connection. */
  readonly onLeaveRoom: () => void;
}

export interface RoomSessionHandlers {
  readonly onMessage: (message: ServerMessage) => void;
  /** The connection closed without being asked to, and not after a closing error. */
  readonly onLost: () => void;
}

/**
 * One connection to a room: the socket, this player's seat and the latest room state. A closing
 * error closes the socket itself, after passing the error on.
 */
export class RoomSession {
  readonly #client: RoomClient;
  #seat: Seat | null = null;
  #room: RoomState | null = null;

  constructor(url: string, firstMessage: ClientMessage, handlers: RoomSessionHandlers) {
    this.#client = openRoom(url, firstMessage, {
      onMessage: (message) => {
        if (message.type === 'welcome') {
          this.#seat = message.seat;
        } else if (message.type === 'roomState') {
          this.#room = message;
        }
        handlers.onMessage(message);
        if (message.type === 'error' && isClosingError(message.code)) {
          this.close();
        }
      },
      onClose: handlers.onLost,
    });
  }

  /** This player's seat, once the server has sent `welcome`. */
  get seat(): Seat | null {
    return this.#seat;
  }

  /** The latest room state, or null before the first one. */
  get room(): RoomState | null {
    return this.#room;
  }

  send(message: ClientMessage): void {
    this.#client.send(message);
  }

  close(): void {
    this.#client.close();
  }
}
