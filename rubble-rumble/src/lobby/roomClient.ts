import { decodeServerMessage, encodeMessage, type ClientMessage, type ServerMessage } from '../protocol/messages';

export interface RoomClientHandlers {
  readonly onMessage: (message: ServerMessage) => void;
  readonly onClose: () => void;
}

export interface RoomClient {
  /** Sends a message once the socket is open. Anything sent before then, or after it closes, is dropped. */
  readonly send: (message: ClientMessage) => void;
  /** Closes the socket. No close handler is called for a close you asked for. */
  readonly close: () => void;
}

/** Opens `url`, sends `firstMessage` once it is open, and passes on every message the server sends. No retries. */
export function openRoom(url: string, firstMessage: ClientMessage, handlers: RoomClientHandlers): RoomClient {
  const socket = new WebSocket(url);
  let closedByUs = false;

  socket.addEventListener('open', () => socket.send(encodeMessage(firstMessage)));
  socket.addEventListener('message', (event: MessageEvent<string | Blob | ArrayBuffer>) => {
    if (typeof event.data !== 'string') {
      return;
    }
    const message = decodeServerMessage(event.data);
    if (message !== null) {
      handlers.onMessage(message);
    }
  });
  socket.addEventListener('close', () => {
    if (!closedByUs) {
      handlers.onClose();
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
      socket.close();
    },
  };
}
