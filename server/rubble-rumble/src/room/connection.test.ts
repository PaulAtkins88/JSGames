import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../../../../rubble-rumble/src/protocol/messages';
import { handleDisconnect, handleMessage, type ConnectionOutcome, type SocketState } from './connection';
import { createRoom, type Room } from './room';

const CODE = 'ABCD';
const creating: SocketState = { kind: 'creating' };
const joining: SocketState = { kind: 'joining' };

const create = (playerName = 'Host', protocolVersion = PROTOCOL_VERSION): string =>
  JSON.stringify({ type: 'createRoom', protocolVersion, playerName });
const join = (playerName: string, roomCode = CODE, protocolVersion = PROTOCOL_VERSION): string =>
  JSON.stringify({ type: 'joinRoom', protocolVersion, playerName, roomCode });

const roomAfter = (outcome: ConnectionOutcome): Room => {
  if (outcome.room === null) {
    throw new Error('expected a room');
  }
  return outcome.room;
};

/** A room with `count` players, built through the same messages a page sends. */
const roomWith = (count: number): Room => {
  let room = roomAfter(handleMessage(null, CODE, creating, create('P1')));
  for (let n = 2; n <= count; n += 1) {
    room = roomAfter(handleMessage(room, CODE, joining, join(`P${n}`)));
  }
  return room;
};

const error = (code: string) => [{ type: 'error', code }];

describe('handleMessage', () => {
  it('creates the room with the creator in seat 1 and tells everyone', () => {
    expect(handleMessage(null, CODE, creating, create('Paul'))).toEqual({
      room: createRoom(CODE, 'Paul'),
      socket: { kind: 'seated', seat: 1 },
      replies: [{ type: 'welcome', roomCode: CODE, seat: 1 }],
      broadcastRoomState: true,
      close: false,
    });
  });

  it('seats a joining player in the next seat', () => {
    const outcome = handleMessage(roomWith(1), CODE, joining, join('Sam'));
    expect(outcome.socket).toEqual({ kind: 'seated', seat: 2 });
    expect(outcome.replies).toEqual([{ type: 'welcome', roomCode: CODE, seat: 2 }]);
    expect(outcome.broadcastRoomState).toBe(true);
    expect(outcome.room?.players).toEqual([
      { seat: 1, name: 'P1' },
      { seat: 2, name: 'Sam' },
    ]);
  });

  it('refuses a seventh player with roomFull and closes their socket', () => {
    const full = roomWith(6);
    expect(full.players).toHaveLength(6);
    expect(handleMessage(full, CODE, joining, join('P7'))).toEqual({
      room: full,
      socket: joining,
      replies: error('roomFull'),
      broadcastRoomState: false,
      close: true,
    });
  });

  it('gives roomNotFound for a code that is not this room', () => {
    const room = roomWith(1);
    const outcome = handleMessage(room, CODE, joining, join('Sam', 'WXYZ'));
    expect(outcome.replies).toEqual(error('roomNotFound'));
    expect(outcome.room).toBe(room);
    expect(outcome.close).toBe(true);
  });

  it('gives roomNotFound when there is no room', () => {
    const outcome = handleMessage(null, CODE, joining, join('Sam'));
    expect(outcome.replies).toEqual(error('roomNotFound'));
    expect(outcome.room).toBeNull();
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a message it does not know, and closes an unseated socket', () => {
    const outcome = handleMessage(null, CODE, creating, JSON.stringify({ type: 'dance' }));
    expect(outcome.replies).toEqual(error('invalidMessage'));
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a binary frame', () => {
    expect(handleMessage(null, CODE, creating, null).replies).toEqual(error('invalidMessage'));
  });

  it('gives protocolMismatch for an old version', () => {
    const outcome = handleMessage(null, CODE, creating, create('Paul', 0));
    expect(outcome.replies).toEqual(error('protocolMismatch'));
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a message that does not fit the socket', () => {
    const room = roomWith(1);
    expect(handleMessage(room, CODE, creating, join('Sam')).replies).toEqual(error('invalidMessage'));
    expect(handleMessage(room, CODE, joining, create('Sam')).replies).toEqual(error('invalidMessage'));
    expect(handleMessage(room, CODE, creating, create('Sam')).replies).toEqual(error('invalidMessage'));
  });

  it('keeps a seated socket open after a bad message', () => {
    const room = roomWith(2);
    const seated: SocketState = { kind: 'seated', seat: 2 };
    expect(handleMessage(room, CODE, seated, join('Again'))).toEqual({
      room,
      socket: seated,
      replies: error('invalidMessage'),
      broadcastRoomState: false,
      close: false,
    });
  });
});

describe('handleDisconnect', () => {
  it('hands the host on when the host leaves', () => {
    const change = handleDisconnect(roomWith(3), { kind: 'seated', seat: 1 });
    expect(change.broadcastRoomState).toBe(true);
    expect(change.room?.hostSeat).toBe(2);
    expect(change.room?.players.map((player) => player.seat)).toEqual([2, 3]);
  });

  it('empties the room when the last player leaves', () => {
    expect(handleDisconnect(roomWith(1), { kind: 'seated', seat: 1 })).toEqual({
      room: null,
      broadcastRoomState: false,
    });
  });

  it('changes nothing for a socket that never took a seat', () => {
    const room = roomWith(2);
    expect(handleDisconnect(room, joining)).toEqual({ room, broadcastRoomState: false });
  });
});
