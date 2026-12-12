import {
  PING_INTERVAL_MS,
  PING_TEXT,
  PONG_TEXT,
  decodeServerMessage,
  encodeMessage,
  type ClientMessage,
  type ServerMessage,
} from '../protocol/messages';

export interface RoomClientHandlers {
  readonly onMessage: (message: ServerMessage) => void;
  /** The socket closed without being asked to, with the close code the browser reports. */
  readonly onClose: (closeCode: number) => void;
}

export interface RoomClient {
  /** Sends a message once the socket is open. Anything sent before then, or after it closes, is dropped. */
  readonly send: (message: ClientMessage) => void;
  /** Closes the socket. No close handler is called for a close you asked for. */
  readonly close: () => void;
}

/**
 * Opens `url`, sends `firstMessage` once it is open, and passes on every message the server sends.
 * While the socket is open it sends the heartbeat text every `PING_INTERVAL_MS`; the server's reply
 * is not a message and is dropped. No retries: `RoomSession` decides about those.
 */
export function openRoom(url: string, firstMessage: ClientMessage, handlers: RoomClientHandlers): RoomClient {
  const socket = new WebSocket(url);
  let closedByUs = false;
  let heartbeat: number | undefined;

  socket.addEventListener('open', () => {
    socket.send(encodeMessage(firstMessage));
    heartbeat = window.setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(PING_TEXT);
      }
    }, PING_INTERVAL_MS);
  });
  socket.addEventListener('message', (event: MessageEvent<string | Blob | ArrayBuffer>) => {
    if (typeof event.data !== 'string' || event.data === PONG_TEXT) {
      return;
    }
    const message = decodeServerMessage(event.data);
    if (message !== null) {
      handlers.onMessage(message);
    }
  });
  socket.addEventListener('close', (event) => {
    window.clearInterval(heartbeat);
    if (!closedByUs) {
      handlers.onClose(event.code);
    }
  });

  return {
    send: (message) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(encodeMessage(message));
      }
    },
    close: () => {
      closedByUs = true;
      window.clearInterval(heartbeat);
      socket.close();
    },
  };
}
