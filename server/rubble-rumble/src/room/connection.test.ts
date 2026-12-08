import { describe, expect, it } from 'vitest';
import { encodeBoard } from '../../../../rubble-rumble/src/protocol/boardRows';
import {
  COUNTDOWN_MS,
  PROTOCOL_VERSION,
  type ClientMessage,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';
import { createBoard } from '../../../../rubble-rumble/src/rules/cells';
import {
  handleDisconnect,
  handleMessage,
  type Broadcast,
  type ConnectionOutcome,
  type SocketState,
} from './connection';
import { createRoom, roomStateMessage, type Room } from './room';
import { dropAtSpawn } from '../../test/spawnDrops';

const CODE = 'ABCD';
const SEED = 4242;
const drawSeed = (): number => SEED;
const creating: SocketState = { kind: 'creating' };
const joining: SocketState = { kind: 'joining' };

const create = (playerName = 'Host', protocolVersion = PROTOCOL_VERSION): string =>
  JSON.stringify({ type: 'createRoom', protocolVersion, playerName });
const join = (playerName: string, roomCode = CODE, protocolVersion = PROTOCOL_VERSION): string =>
  JSON.stringify({ type: 'joinRoom', protocolVersion, playerName, roomCode });

const roomAfter = (outcome: Pick<ConnectionOutcome, 'room'>): Room => {
  if (outcome.room === null) {
    throw new Error('expected a room');
  }
  return outcome.room;
};

/** A room with `count` players, built through the same messages a page sends. */
const roomWith = (count: number): Room => {
  let room = roomAfter(handleMessage(null, CODE, creating, create('P1'), drawSeed));
  for (let n = 2; n <= count; n += 1) {
    room = roomAfter(handleMessage(room, CODE, joining, join(`P${n}`), drawSeed));
  }
  return room;
};

const error = (code: string) => [{ type: 'error', code }];

describe('handleMessage', () => {
  it('creates the room with the creator in seat 1 and tells everyone', () => {
    expect(handleMessage(null, CODE, creating, create('Paul'), drawSeed)).toEqual({
      room: createRoom(CODE, 'Paul'),
      socket: { kind: 'seated', seat: 1 },
      replies: [{ type: 'welcome', roomCode: CODE, seat: 1 }],
      broadcasts: [{ message: roomStateMessage(createRoom(CODE, 'Paul')), except: null }],
      close: false,
    });
  });

  it('seats a joining player in the next seat', () => {
    const outcome = handleMessage(roomWith(1), CODE, joining, join('Sam'), drawSeed);
    expect(outcome.socket).toEqual({ kind: 'seated', seat: 2 });
    expect(outcome.replies).toEqual([{ type: 'welcome', roomCode: CODE, seat: 2 }]);
    expect(outcome.room?.players.map((player) => player.name)).toEqual(['P1', 'Sam']);
    expect(outcome.broadcasts).toEqual([{ message: roomStateMessage(roomAfter(outcome)), except: null }]);
  });

  it('refuses a seventh player with roomFull and closes their socket', () => {
    const full = roomWith(6);
    expect(full.players).toHaveLength(6);
    expect(handleMessage(full, CODE, joining, join('P7'), drawSeed)).toEqual({
      room: full,
      socket: joining,
      replies: error('roomFull'),
      broadcasts: [],
      close: true,
    });
  });

  it('gives roomNotFound for a code that is not this room', () => {
    const room = roomWith(1);
    const outcome = handleMessage(room, CODE, joining, join('Sam', 'WXYZ'), drawSeed);
    expect(outcome.replies).toEqual(error('roomNotFound'));
    expect(outcome.room).toBe(room);
    expect(outcome.close).toBe(true);
  });

  it('gives roomNotFound when there is no room', () => {
    const outcome = handleMessage(null, CODE, joining, join('Sam'), drawSeed);
    expect(outcome.replies).toEqual(error('roomNotFound'));
    expect(outcome.room).toBeNull();
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a message it does not know, and closes an unseated socket', () => {
    const outcome = handleMessage(null, CODE, creating, JSON.stringify({ type: 'dance' }), drawSeed);
    expect(outcome.replies).toEqual(error('invalidMessage'));
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a binary frame', () => {
    expect(handleMessage(null, CODE, creating, null, drawSeed).replies).toEqual(error('invalidMessage'));
  });

  it('gives protocolMismatch for an old version', () => {
    const outcome = handleMessage(null, CODE, creating, create('Paul', 0), drawSeed);
    expect(outcome.replies).toEqual(error('protocolMismatch'));
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a message that does not fit the socket', () => {
    const room = roomWith(1);
    expect(handleMessage(room, CODE, creating, join('Sam'), drawSeed).replies).toEqual(error('invalidMessage'));
    expect(handleMessage(room, CODE, joining, create('Sam'), drawSeed).replies).toEqual(error('invalidMessage'));
    expect(handleMessage(room, CODE, creating, create('Sam'), drawSeed).replies).toEqual(error('invalidMessage'));
  });

  it('keeps a seated socket open after a bad message', () => {
    const room = roomWith(2);
    const seated: SocketState = { kind: 'seated', seat: 2 };
    expect(handleMessage(room, CODE, seated, join('Again'), drawSeed)).toEqual({
      room,
      socket: seated,
      replies: error('invalidMessage'),
      broadcasts: [],
      close: false,
    });
  });
});

describe('handleDisconnect', () => {
  it('hands the host on when the host leaves', () => {
    const change = handleDisconnect(roomWith(3), { kind: 'seated', seat: 1 });
    expect(change.broadcasts).toEqual([{ message: roomStateMessage(roomAfter(change)), except: null }]);
    expect(change.room?.hostSeat).toBe(2);
    expect(change.room?.players.map((player) => player.seat)).toEqual([2, 3]);
  });

  it('empties the room when the last player leaves', () => {
    expect(handleDisconnect(roomWith(1), { kind: 'seated', seat: 1 })).toEqual({
      room: null,
      broadcasts: [],
    });
  });

  it('broadcasts nothing for a seat that is not taken', () => {
    const room = roomWith(2);
    expect(handleDisconnect(room, { kind: 'seated', seat: 4 })).toEqual({ room, broadcasts: [] });
  });

  it('changes nothing for a socket that never took a seat', () => {
    const room = roomWith(2);
    expect(handleDisconnect(room, joining)).toEqual({ room, broadcasts: [] });
  });
});

const seatedAt = (seat: Seat): SocketState => ({ kind: 'seated', seat });
const send = (message: ClientMessage): string => JSON.stringify(message);
const all = (message: ServerMessage): Broadcast => ({ message, except: null });

/** Runs one message from a seated socket. */
const act = (room: Room, seat: Seat, message: ClientMessage): ConnectionOutcome =>
  handleMessage(room, CODE, seatedAt(seat), send(message), drawSeed);

/** A room of `count` players, all ready, with the host's round started through the messages. */
const playingRoom = (count: number): Room => {
  let room = roomWith(count);
  for (let seat = 1; seat <= count; seat += 1) {
    room = roomAfter(act(room, seat as Seat, { type: 'setReady', ready: true }));
  }
  return roomAfter(act(room, 1, { type: 'startRound' }));
};

/** The hard-drop at spawn that a well-behaved client would send next for `seat`. */
const nextLock = (room: Room, seat: Seat): ClientMessage => {
  const player = room.round?.players.find((candidate) => candidate.seat === seat);
  const placement = player && dropAtSpawn(player.board, SEED, player.nextPieceIndex);
  if (!placement) {
    throw new Error(`seat ${seat} has nothing to lock`);
  }
  return { type: 'lock', ...placement };
};

describe('setReady', () => {
  it('updates the player and broadcasts roomState to everyone', () => {
    const outcome = act(roomWith(2), 2, { type: 'setReady', ready: true });
    expect(outcome.replies).toEqual([]);
    expect(roomAfter(outcome).players.map((player) => player.ready)).toEqual([false, true]);
    expect(outcome.broadcasts).toEqual([all(roomStateMessage(roomAfter(outcome)))]);
    expect(outcome.close).toBe(false);
  });

  it('saves and broadcasts nothing when the flag is unchanged', () => {
    const room = roomWith(2);
    const outcome = act(room, 2, { type: 'setReady', ready: false });
    expect(outcome.room).toBe(room);
    expect(outcome.broadcasts).toEqual([]);
  });
});

describe('startRound', () => {
  const readyRoom = (count: number): Room =>
    Array.from({ length: count }, (_, index) => (index + 1) as Seat).reduce(
      (room, seat) => roomAfter(act(room, seat, { type: 'setReady', ready: true })),
      roomWith(count),
    );

  it('refuses a non-host with notHost and keeps the socket open', () => {
    const room = readyRoom(2);
    expect(act(room, 2, { type: 'startRound' })).toEqual({
      room,
      socket: seatedAt(2),
      replies: error('notHost'),
      broadcasts: [],
      close: false,
    });
  });

  it('refuses with cannotStart for one player, someone not ready, or a round in progress', () => {
    expect(act(readyRoom(1), 1, { type: 'startRound' }).replies).toEqual(error('cannotStart'));
    const notReady = roomAfter(act(readyRoom(2), 2, { type: 'setReady', ready: false }));
    const refused = act(notReady, 1, { type: 'startRound' });
    expect(refused.replies).toEqual(error('cannotStart'));
    expect(refused.close).toBe(false);
    expect(refused.room).toBe(notReady);
    expect(refused.broadcasts).toEqual([]);
    expect(act(playingRoom(2), 1, { type: 'startRound' }).replies).toEqual(error('cannotStart'));
  });

  it('broadcasts roundStarting with the seed, then roomState in the playing phase', () => {
    const outcome = act(readyRoom(2), 1, { type: 'startRound' });
    const room = roomAfter(outcome);
    expect(outcome.replies).toEqual([]);
    expect(outcome.broadcasts).toEqual([
      all({ type: 'roundStarting', seed: SEED, countdownMs: COUNTDOWN_MS }),
      all(roomStateMessage(room)),
    ]);
    expect(roomStateMessage(room)).toMatchObject({
      phase: 'playing',
      players: [expect.objectContaining({ ready: false, inRound: true }), expect.objectContaining({ ready: false })],
    });
  });
});

describe('lock', () => {
  it('replies lockAccepted and tells everyone else the new board, but not the locker', () => {
    const room = playingRoom(2);
    const outcome = act(room, 2, nextLock(room, 2));
    const board = outcome.room?.round?.players.find((player) => player.seat === 2)?.board;
    expect(outcome.replies).toEqual([{ type: 'lockAccepted', pieceIndex: 0, linesCleared: 0, effects: [] }]);
    expect(outcome.broadcasts).toEqual([
      { message: { type: 'boardChanged', seat: 2, board: encodeBoard(board ?? createBoard()) }, except: 2 },
    ]);
    expect(board).not.toEqual(createBoard());
  });

  it('replies lockRejected with the expected piece and the true board, and broadcasts nothing', () => {
    const room = playingRoom(2);
    const lock = nextLock(room, 1);
    if (lock.type !== 'lock') {
      throw new Error('expected a lock');
    }
    const outcome = act(room, 1, { ...lock, pieceIndex: 3 });
    expect(outcome).toEqual({
      room,
      socket: seatedAt(1),
      replies: [{ type: 'lockRejected', pieceIndex: 0, reason: 'wrongPiece', board: encodeBoard(createBoard()) }],
      broadcasts: [],
      close: false,
    });
  });

  it('gives each rejection reason with the server board', () => {
    let room = playingRoom(2);
    room = roomAfter(act(room, 1, nextLock(room, 1)));
    const lock = nextLock(room, 1);
    if (lock.type !== 'lock') {
      throw new Error('expected a lock');
    }
    const board = encodeBoard(room.round?.players[0]?.board ?? createBoard());
    const reasonOf = (message: ClientMessage) => act(room, 1, message).replies;
    expect(reasonOf({ ...lock, row: lock.row + 1 })).toEqual([
      { type: 'lockRejected', pieceIndex: 1, reason: 'doesNotFit', board },
    ]);
    expect(reasonOf({ ...lock, row: lock.row - 1 })).toEqual([
      { type: 'lockRejected', pieceIndex: 1, reason: 'notResting', board },
    ]);
  });

  it('ignores a lock when there is no round', () => {
    const room = roomWith(2);
    expect(act(room, 1, { type: 'lock', pieceIndex: 0, rotation: 0, row: 0, col: 0 })).toEqual({
      room,
      socket: seatedAt(1),
      replies: [],
      broadcasts: [],
      close: false,
    });
  });

  it('ignores a lock from a knocked-out seat', () => {
    let room = playingRoom(3);
    let outcome = act(room, 2, nextLock(room, 2));
    while (outcome.room?.round?.players.some((player) => player.seat === 2)) {
      room = roomAfter(outcome);
      outcome = act(room, 2, nextLock(room, 2));
    }
    const after = roomAfter(outcome);
    const ignored = act(after, 2, { type: 'lock', pieceIndex: 9, rotation: 0, row: 0, col: 0 });
    expect(ignored.replies).toEqual([]);
    expect(ignored.broadcasts).toEqual([]);
    expect(ignored.room).toBe(after);
  });

  it('keeps going after a knockout when two players remain: boardChanged, then roomState', () => {
    let room = playingRoom(3);
    let outcome = act(room, 2, nextLock(room, 2));
    while (outcome.room?.round?.players.some((player) => player.seat === 2)) {
      room = roomAfter(outcome);
      outcome = act(room, 2, nextLock(room, 2));
    }
    const after = roomAfter(outcome);
    expect(outcome.broadcasts.map((broadcast) => broadcast.message.type)).toEqual(['boardChanged', 'roomState']);
    expect(outcome.broadcasts[0]?.except).toBe(2);
    expect(outcome.broadcasts[1]).toEqual(all(roomStateMessage(after)));
    expect(roomStateMessage(after).phase).toBe('playing');
  });

  it('ends the round when the second of two is knocked out: boardChanged, roundOver, roomState', () => {
    let room = playingRoom(2);
    let outcome = act(room, 2, nextLock(room, 2));
    while (outcome.room?.round !== null) {
      room = roomAfter(outcome);
      outcome = act(room, 2, nextLock(room, 2));
    }
    const after = roomAfter(outcome);
    expect(outcome.broadcasts.map((broadcast) => broadcast.message.type)).toEqual([
      'boardChanged',
      'roundOver',
      'roomState',
    ]);
    expect(outcome.broadcasts[1]).toEqual(all({ type: 'roundOver', winner: 1 }));
    expect(outcome.broadcasts[2]).toEqual(all(roomStateMessage(after)));
    expect(roomStateMessage(after)).toMatchObject({
      phase: 'lobby',
      players: [expect.objectContaining({ tally: 1, inRound: false }), expect.objectContaining({ tally: 0 })],
    });
  });
});

describe('createRoom and joinRoom from a seated socket', () => {
  it('stay invalidMessage without closing', () => {
    const room = playingRoom(2);
    expect(act(room, 1, { type: 'createRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'X' })).toMatchObject({
      replies: error('invalidMessage'),
      close: false,
    });
  });
});

describe('handleDisconnect mid-round', () => {
  it('hands the win to the last player: roundOver, then roomState', () => {
    const change = handleDisconnect(playingRoom(2), seatedAt(2));
    const room = roomAfter(change);
    expect(change.broadcasts).toEqual([all({ type: 'roundOver', winner: 1 }), all(roomStateMessage(room))]);
    expect(room.players).toEqual([expect.objectContaining({ seat: 1, tally: 1 })]);
  });

  it('only sends roomState when the round goes on', () => {
    const change = handleDisconnect(playingRoom(3), seatedAt(3));
    expect(change.broadcasts).toEqual([all(roomStateMessage(roomAfter(change)))]);
  });
});
