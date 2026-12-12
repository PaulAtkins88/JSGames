import { PROTOCOL_VERSION, type ClientMessage, type Seat } from '../../../rubble-rumble/src/protocol/messages';
import type { ConnectionOutcome, ServerContext, SocketState } from '../src/room/connection';
import type { Room } from '../src/room/room';

/** Test support for the room rules: a room code, a clock start and a context with counted tokens. */

export const CODE = 'ABCD';
export const START = 1_000_000;

let tokenCount = 0;

/** A fresh token each call, in the shape of a real one (22 base64url characters). */
export const drawToken = (): string => {
  tokenCount += 1;
  return `token${tokenCount}`.padEnd(22, '_');
};

/** The rules' view of the world at `now`, with every uint32 from `draw`. */
export const contextAt = (now: number, draw: () => number): ServerContext => ({ now, drawUint32: draw, drawToken });

export const send = (message: ClientMessage): string => JSON.stringify(message);

export const createText = (playerName = 'Host', protocolVersion = PROTOCOL_VERSION): string =>
  JSON.stringify({ type: 'createRoom', protocolVersion, playerName });

export const joinText = (playerName: string, roomCode = CODE, protocolVersion = PROTOCOL_VERSION): string =>
  JSON.stringify({ type: 'joinRoom', protocolVersion, playerName, roomCode });

export const rejoinText = (reconnectToken: string, roomCode = CODE): string =>
  send({ type: 'rejoinRoom', protocolVersion: PROTOCOL_VERSION, roomCode, reconnectToken });

export const roomAfter = (outcome: { readonly room: Room | null }): Room => {
  if (outcome.room === null) {
    throw new Error('expected a room');
  }
  return outcome.room;
};

export const tokenOf = (room: Room, seat: Seat): string => {
  const player = room.players.find((candidate) => candidate.seat === seat);
  if (player === undefined) {
    throw new Error(`seat ${seat} is free`);
  }
  return player.reconnectToken;
};

/** The socket that holds `seat` in `room` now. */
export const seatedIn = (room: Room, seat: Seat): SocketState => ({ kind: 'seated', seat, token: tokenOf(room, seat) });

/** The token a `welcome` among the replies carries. */
export const welcomeToken = (outcome: ConnectionOutcome): string => {
  const welcome = outcome.replies.find((reply) => reply.type === 'welcome');
  if (welcome?.type !== 'welcome') {
    throw new Error('expected a welcome');
  }
  return welcome.reconnectToken;
};
