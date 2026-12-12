import { describe, expect, it } from 'vitest';
import { encodeBoard } from '../../../../rubble-rumble/src/protocol/boardRows';
import {
  COUNTDOWN_MS,
  MAX_MESSAGE_LENGTH,
  PROTOCOL_VERSION,
  type ClientMessage,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';
import { pieceAt } from '../../../../rubble-rumble/src/rules/bag';
import { createBoard, type ChargeKind } from '../../../../rubble-rumble/src/rules/cells';
import { landingPiece, spawnPiece } from '../../../../src/shared/blocks/piece';
import {
  handleDisconnect,
  handleMessage,
  roundChanges,
  type Broadcast,
  type ConnectionOutcome,
  type ServerContext,
  type SocketState,
} from './connection';
import { createRoom, roomStateMessage, type Room } from './room';
import { newRound, type Round, type RoundPlayer } from './round';
import { dropAtSpawn } from '../../test/spawnDrops';
import {
  CODE,
  START,
  contextAt,
  createText as create,
  joinText as join,
  roomAfter,
  seatedIn,
  send,
  welcomeToken,
} from '../../test/roomSupport';

const SEED = 4242;
const drawUint32 = (): number => SEED;
const creating: SocketState = { kind: 'creating' };
const joining: SocketState = { kind: 'joining' };
const left: SocketState = { kind: 'left' };

/** Every message in these tests comes a second after the one before, so no lock is ever too soon. */
let clock = START;
const context = (draw: () => number = drawUint32): ServerContext => {
  clock += 1000;
  return contextAt(clock, draw);
};

/** A room with `count` players, built through the same messages a page sends. */
const roomWith = (count: number): Room => {
  let room = roomAfter(handleMessage(null, CODE, creating, create('P1'), context()));
  for (let n = 2; n <= count; n += 1) {
    room = roomAfter(handleMessage(room, CODE, joining, join(`P${n}`), context()));
  }
  return room;
};

const error = (code: string) => [{ type: 'error', code }];

describe('handleMessage', () => {
  it('creates the room with the creator in seat 1 and tells everyone', () => {
    const outcome = handleMessage(null, CODE, creating, create('Paul'), context());
    const token = welcomeToken(outcome);
    expect(outcome).toEqual({
      room: createRoom(CODE, 'Paul', token),
      socket: { kind: 'seated', seat: 1, token },
      replies: [{ type: 'welcome', roomCode: CODE, seat: 1, reconnectToken: token }],
      broadcasts: [{ message: roomStateMessage(createRoom(CODE, 'Paul', token)), to: { kind: 'everyone' } }],
      close: false,
    });
  });

  it('seats a joining player in the next seat', () => {
    const outcome = handleMessage(roomWith(1), CODE, joining, join('Sam'), context());
    const token = welcomeToken(outcome);
    expect(outcome.socket).toEqual({ kind: 'seated', seat: 2, token });
    expect(outcome.replies).toEqual([{ type: 'welcome', roomCode: CODE, seat: 2, reconnectToken: token }]);
    expect(outcome.room?.players.map((player) => player.name)).toEqual(['P1', 'Sam']);
    expect(outcome.broadcasts).toEqual([{ message: roomStateMessage(roomAfter(outcome)), to: { kind: 'everyone' } }]);
  });

  it('refuses a seventh player with roomFull and closes their socket', () => {
    const full = roomWith(6);
    expect(full.players).toHaveLength(6);
    expect(handleMessage(full, CODE, joining, join('P7'), context())).toEqual({
      room: full,
      socket: left,
      replies: error('roomFull'),
      broadcasts: [],
      close: true,
    });
  });

  it('gives roomNotFound for a code that is not this room', () => {
    const room = roomWith(1);
    const outcome = handleMessage(room, CODE, joining, join('Sam', 'WXYZ'), context());
    expect(outcome.replies).toEqual(error('roomNotFound'));
    expect(outcome.room).toBe(room);
    expect(outcome.close).toBe(true);
  });

  it('gives roomNotFound when there is no room', () => {
    const outcome = handleMessage(null, CODE, joining, join('Sam'), context());
    expect(outcome.replies).toEqual(error('roomNotFound'));
    expect(outcome.room).toBeNull();
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a message it does not know, and closes an unseated socket', () => {
    const outcome = handleMessage(null, CODE, creating, JSON.stringify({ type: 'dance' }), context());
    expect(outcome.replies).toEqual(error('invalidMessage'));
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a binary frame or one over the size limit, and closes even a seated socket', () => {
    expect(handleMessage(null, CODE, creating, null, context()).replies).toEqual(error('invalidMessage'));
    const room = roomWith(2);
    const outcome = handleMessage(room, CODE, seatedIn(room, 2), 'x'.repeat(MAX_MESSAGE_LENGTH + 1), context());
    expect(outcome).toMatchObject({ socket: left, replies: error('invalidMessage'), close: true });
    // The player is dropped, not gone: their seat waits for them.
    expect(roomStateMessage(roomAfter(outcome)).players[1]).toMatchObject({ seat: 2, connected: false });
    expect(handleMessage(room, CODE, seatedIn(room, 1), null, context()).close).toBe(true);
  });

  it('gives protocolMismatch for an old version', () => {
    const outcome = handleMessage(null, CODE, creating, create('Paul', 0), context());
    expect(handleMessage(null, CODE, creating, create('Paul', 1), context()).replies).toEqual(
      error('protocolMismatch'),
    );
    expect(outcome.replies).toEqual(error('protocolMismatch'));
    expect(outcome.close).toBe(true);
  });

  it('gives invalidMessage for a message that does not fit the socket', () => {
    const room = roomWith(1);
    expect(handleMessage(room, CODE, creating, join('Sam'), context()).replies).toEqual(error('invalidMessage'));
    expect(handleMessage(room, CODE, joining, create('Sam'), context()).replies).toEqual(error('invalidMessage'));
    expect(handleMessage(room, CODE, creating, create('Sam'), context()).replies).toEqual(error('invalidMessage'));
  });

  it('keeps a seated socket open after a bad message', () => {
    const room = roomWith(2);
    const seated = seatedIn(room, 2);
    expect(handleMessage(room, CODE, seated, join('Again'), context())).toEqual({
      room,
      socket: seated,
      replies: error('invalidMessage'),
      broadcasts: [],
      close: false,
    });
  });
});

describe('handleDisconnect', () => {
  it('keeps the seat, marks the player disconnected and hands the host on', () => {
    const room = roomWith(3);
    const change = handleDisconnect(room, seatedIn(room, 1), clock);
    expect(change.broadcasts).toEqual([{ message: roomStateMessage(roomAfter(change)), to: { kind: 'everyone' } }]);
    expect(change.room?.hostSeat).toBe(2);
    expect(roomStateMessage(roomAfter(change)).players.map((player) => [player.seat, player.connected])).toEqual([
      [1, false],
      [2, true],
      [3, true],
    ]);
  });

  it('keeps the room when the last player drops', () => {
    const room = roomWith(1);
    expect(handleDisconnect(room, seatedIn(room, 1), clock).room?.players).toHaveLength(1);
  });

  it('changes nothing for a socket that no longer holds its seat', () => {
    const room = roomWith(2);
    expect(handleDisconnect(room, { kind: 'seated', seat: 4, token: 'x' }, clock)).toEqual({ room, broadcasts: [] });
    expect(handleDisconnect(room, { kind: 'seated', seat: 2, token: 'old' }, clock)).toEqual({
      room,
      broadcasts: [],
    });
  });

  it('changes nothing for a socket that never took a seat, or has left', () => {
    const room = roomWith(2);
    expect(handleDisconnect(room, joining, clock)).toEqual({ room, broadcasts: [] });
    expect(handleDisconnect(room, left, clock)).toEqual({ room, broadcasts: [] });
  });
});

const all = (message: ServerMessage): Broadcast => ({ message, to: { kind: 'everyone' } });
const only = (seat: Seat, message: ServerMessage): Broadcast => ({ message, to: { kind: 'only', seat } });

/** Runs one message from a seated socket. */
const act = (room: Room, seat: Seat, message: ClientMessage, draw: () => number = drawUint32): ConnectionOutcome =>
  handleMessage(room, CODE, seatedIn(room, seat), send(message), context(draw));

/** A room of `count` players, all ready, with the host's round started through the messages and its countdown over. */
const playingRoom = (count: number): Room => {
  let room = roomWith(count);
  for (let seat = 1; seat <= count; seat += 1) {
    room = roomAfter(act(room, seat as Seat, { type: 'setReady', ready: true }));
  }
  const started = roomAfter(act(room, 1, { type: 'startRound' }));
  clock += COUNTDOWN_MS;
  return started;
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
      socket: seatedIn(room, 2),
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
      only(1, { type: 'aimChanged', seat: 2 }),
      only(2, { type: 'aimChanged', seat: 1 }),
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
      {
        message: { type: 'boardChanged', seat: 2, board: encodeBoard(board ?? createBoard()) },
        to: { kind: 'allBut', seat: 2 },
      },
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
      socket: seatedIn(room, 1),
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
      socket: seatedIn(room, 1),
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
    expect(outcome.broadcasts.map((broadcast) => broadcast.message.type)).toEqual([
      'boardChanged',
      'aimChanged',
      'roomState',
    ]);
    expect(outcome.broadcasts[0]?.to).toEqual({ kind: 'allBut', seat: 2 });
    expect(outcome.broadcasts[2]).toEqual(all(roomStateMessage(after)));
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

describe('aim', () => {
  it('tells only the sender their new aim', () => {
    const room = playingRoom(3);
    const outcome = act(room, 1, { type: 'aim', seat: 3 });
    expect(outcome.replies).toEqual([]);
    expect(outcome.broadcasts).toEqual([only(1, { type: 'aimChanged', seat: 3 })]);
    expect(outcome.room?.round?.players[0]?.aim).toBe(3);
  });

  it.each([
    ['their own seat', 1],
    ['a seat that is not in the round', 5],
    ['the seat they already aim at', 2],
  ] as const)('says nothing and changes nothing for %s', (_, target) => {
    const room = playingRoom(3);
    const outcome = act(room, 1, { type: 'aim', seat: target });
    expect(outcome.room).toBe(room);
    expect(outcome.replies).toEqual([]);
    expect(outcome.broadcasts).toEqual([]);
  });

  it('says nothing when there is no round', () => {
    const room = roomWith(2);
    expect(act(room, 1, { type: 'aim', seat: 2 })).toMatchObject({ room, replies: [], broadcasts: [] });
  });
});

describe('line-clear attacks', () => {
  const solid = { kind: 'rubble' } as const;

  /** The first seed whose piece 0 is an I. */
  const seed =
    Array.from({ length: 100 }, (_, index) => index + 1).find((candidate) => pieceAt(candidate, 0) === 'I') ?? 0;

  /** Seat 1 is one vertical I from clearing four lines; seat 2 has nothing. */
  const attackRoom = (): Room => {
    const room = playingRoom(2);
    const board = createBoard().map((row, index) =>
      index >= 16 ? row.map((_, col) => (col === 0 ? null : solid)) : row,
    );
    return {
      ...room,
      round: room.round && {
        ...room.round,
        seed,
        players: room.round.players.map((p) => (p.seat === 1 ? { ...p, board } : p)),
      },
    };
  };

  const verticalI = (room: Room): ClientMessage => {
    const player = room.round?.players[0];
    const spawned = player && spawnPiece(player.board, 'I');
    if (!player || !spawned) {
      throw new Error('the I should spawn');
    }
    const landed = landingPiece(player.board, { ...spawned, rotation: 1, col: 0 });
    return { type: 'lock', pieceIndex: 0, rotation: landed.rotation, row: landed.row, col: landed.col };
  };

  it('gives the target an incoming message and carries effects in lockAccepted', () => {
    const room = attackRoom();
    const outcome = act(room, 1, verticalI(room));
    expect(outcome.replies).toEqual([{ type: 'lockAccepted', pieceIndex: 0, linesCleared: 4, effects: [] }]);
    expect(outcome.broadcasts.map((broadcast) => broadcast.message.type)).toEqual(['boardChanged', 'incoming']);
    expect(outcome.broadcasts[1]).toEqual(only(2, { type: 'incoming', rows: 3, charges: [] }));
  });

  it('lockAccepted carries the rubble that lands, with gap columns from the random source', () => {
    const base = playingRoom(2);
    const players = (base.round?.players ?? []).map((p) => (p.seat === 2 ? { ...p, incoming: 2 } : p));
    const room: Room = { ...base, round: base.round && { ...base.round, players } };
    const draws = [14, 25];
    const outcome = act(room, 2, nextLock(room, 2), () => draws.shift() ?? 0);
    expect(outcome.replies).toEqual([
      { type: 'lockAccepted', pieceIndex: 0, linesCleared: 0, effects: [{ kind: 'rubbleRows', gapColumns: [4, 5] }] },
    ]);
    expect(outcome.broadcasts.map((broadcast) => broadcast.message.type)).toEqual(['boardChanged', 'incoming']);
    expect(outcome.broadcasts[1]).toEqual(only(2, { type: 'incoming', rows: 0, charges: [] }));
  });
});

describe('createRoom, joinRoom and rejoinRoom from a seated socket', () => {
  it('stay invalidMessage without closing', () => {
    const room = playingRoom(2);
    expect(act(room, 1, { type: 'createRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'X' })).toMatchObject({
      replies: error('invalidMessage'),
      close: false,
    });
    const rejoin: ClientMessage = {
      type: 'rejoinRoom',
      protocolVersion: PROTOCOL_VERSION,
      roomCode: CODE,
      reconnectToken: 'x'.repeat(22),
    };
    expect(act(room, 1, rejoin)).toMatchObject({ replies: error('invalidMessage'), close: false });
  });
});

describe('leave', () => {
  it('frees the seat at once, closes the socket and hands the host on', () => {
    const outcome = act(roomWith(3), 1, { type: 'leave' });
    expect(outcome).toMatchObject({ socket: left, replies: [], close: true });
    expect(outcome.broadcasts).toEqual([all(roomStateMessage(roomAfter(outcome)))]);
    expect(roomAfter(outcome).hostSeat).toBe(2);
    expect(roomAfter(outcome).players.map((player) => player.seat)).toEqual([2, 3]);
  });

  it('empties the room when the last player leaves', () => {
    expect(act(roomWith(1), 1, { type: 'leave' })).toMatchObject({ room: null, broadcasts: [], close: true });
  });

  it('hands the win to the last player: roundOver, then roomState', () => {
    const change = act(playingRoom(2), 2, { type: 'leave' });
    const room = roomAfter(change);
    expect(change.broadcasts).toEqual([all({ type: 'roundOver', winner: 1 }), all(roomStateMessage(room))]);
    expect(room.players).toEqual([expect.objectContaining({ seat: 1, tally: 1 })]);
  });

  it('sends the new aim of whoever aimed at the leaver, then roomState, when the round goes on', () => {
    const change = act(playingRoom(3), 3, { type: 'leave' });
    expect(change.broadcasts).toEqual([
      only(2, { type: 'aimChanged', seat: 1 }),
      all(roomStateMessage(roomAfter(change))),
    ]);
  });

  it('moves the aim of a player who aimed at the one who left', () => {
    // Seat 2 aims at 3 and seat 1 at 2: when 2 leaves, seat 1 moves on to 3.
    const change = act(playingRoom(3), 2, { type: 'leave' });
    expect(change.broadcasts).toEqual([
      only(1, { type: 'aimChanged', seat: 3 }),
      all(roomStateMessage(roomAfter(change))),
    ]);
  });
});

/** `room` with the given fields set on one player of its round. */
const withPlayer = (room: Room, seat: Seat, fields: Partial<RoundPlayer>): Room => ({
  ...room,
  round: room.round && {
    ...room.round,
    players: room.round.players.map((p) => (p.seat === seat ? { ...p, ...fields } : p)),
  },
});

describe('charges', () => {
  const bankChanged = (bank: readonly ChargeKind[]): ServerMessage => ({ type: 'bankChanged', bank });

  it('fires the front charge: the firer hears the bank, the target hears incoming, nobody else', () => {
    const room = withPlayer(playingRoom(3), 1, { bank: ['rubble', 'spike'], aim: 2 });
    const rubble = act(room, 1, { type: 'fireCharge', at: 'aim' });
    expect(rubble.replies).toEqual([]);
    expect(rubble.broadcasts).toEqual([
      only(1, bankChanged(['spike'])),
      only(2, { type: 'incoming', rows: 1, charges: [] }),
    ]);
    const spike = act(roomAfter(rubble), 1, { type: 'fireCharge', at: 'aim' });
    expect(spike.broadcasts).toEqual([
      only(1, bankChanged([])),
      only(2, { type: 'incoming', rows: 1, charges: ['spike'] }),
    ]);
  });

  it('tells a target about a Tilt in order with the others', () => {
    const room = withPlayer(withPlayer(playingRoom(2), 1, { bank: ['tilt'] }), 2, { incomingCharges: ['spike'] });
    const outcome = act(room, 1, { type: 'fireCharge', at: 'aim' });
    expect(outcome.broadcasts[1]).toEqual(only(2, { type: 'incoming', rows: 0, charges: ['spike', 'tilt'] }));
  });

  it('tells the firer when an Echo is ready, and nobody else', () => {
    const room = withPlayer(playingRoom(3), 1, { bank: ['echo', 'spike'] });
    const outcome = act(room, 1, { type: 'fireCharge', at: 'self' });
    expect(outcome.broadcasts).toEqual([
      only(1, bankChanged(['spike'])),
      only(1, { type: 'echoChanged', armed: true }),
    ]);
    expect(outcome.replies).toEqual([]);
  });

  it('sends no echoChanged when a second Echo changes nothing', () => {
    const room = withPlayer(playingRoom(2), 1, { bank: ['echo'], echo: true });
    const outcome = act(room, 1, { type: 'fireCharge', at: 'self' });
    expect(outcome.broadcasts).toEqual([only(1, bankChanged([]))]);
  });

  it('tells only the firer when a Leech finds an empty bank, and keeps the Leech', () => {
    const room = withPlayer(playingRoom(2), 1, { bank: ['leech', 'tilt'] });
    const outcome = act(room, 1, { type: 'fireCharge', at: 'aim' });
    expect(outcome.replies).toEqual([{ type: 'leechMissed' }]);
    expect(outcome.broadcasts).toEqual([]);
    expect(outcome.room).toBe(room);
  });

  it('tells both players their bank after a Leech', () => {
    const room = withPlayer(withPlayer(playingRoom(2), 1, { bank: ['leech', 'tilt'] }), 2, {
      bank: ['shield', 'spike'],
    });
    const outcome = act(room, 1, { type: 'fireCharge', at: 'aim' });
    expect(outcome.broadcasts).toEqual([only(1, bankChanged(['tilt', 'shield'])), only(2, bankChanged(['spike']))]);
  });

  it('tells the firer about incoming after a Shield', () => {
    const room = withPlayer(playingRoom(2), 1, {
      bank: ['shield'],
      incoming: 2,
      incomingCharges: ['spike', 'sweep'],
    });
    const outcome = act(room, 1, { type: 'fireCharge', at: 'self' });
    expect(outcome.broadcasts).toEqual([
      only(1, { type: 'incoming', rows: 0, charges: ['sweep'] }),
      only(1, bankChanged([])),
    ]);
  });

  it('tells the firer about a Sweep waiting on their own incoming', () => {
    const room = withPlayer(playingRoom(2), 1, { bank: ['sweep'] });
    const outcome = act(room, 1, { type: 'fireCharge', at: 'self' });
    expect(outcome.broadcasts).toEqual([
      only(1, { type: 'incoming', rows: 0, charges: ['sweep'] }),
      only(1, bankChanged([])),
    ]);
  });

  it('sends bankChanged for a cycle, to that player only', () => {
    const room = withPlayer(playingRoom(2), 2, { bank: ['rubble', 'tilt', 'spike'] });
    const outcome = act(room, 2, { type: 'cycleBank' });
    expect(outcome.broadcasts).toEqual([only(2, bankChanged(['tilt', 'spike', 'rubble']))]);
  });

  it('answers nothing when nothing changes', () => {
    const room = withPlayer(playingRoom(2), 1, { bank: ['rubble'] });
    for (const message of [{ type: 'fireCharge', at: 'self' }, { type: 'cycleBank' }] as const) {
      const outcome = act(room, 1, message);
      expect(outcome).toMatchObject({ room, replies: [], broadcasts: [], close: false });
    }
    const empty = playingRoom(2);
    expect(act(empty, 1, { type: 'fireCharge', at: 'aim' })).toMatchObject({
      room: empty,
      replies: [],
      broadcasts: [],
    });
    const lobby = roomWith(2);
    expect(act(lobby, 1, { type: 'fireCharge', at: 'aim' })).toMatchObject({
      room: lobby,
      replies: [],
      broadcasts: [],
    });
    expect(act(lobby, 1, { type: 'cycleBank' })).toMatchObject({ room: lobby, replies: [], broadcasts: [] });
  });

  it('refuses a fireCharge from a socket that has no seat yet', () => {
    const outcome = handleMessage(roomWith(2), CODE, joining, send({ type: 'fireCharge', at: 'aim' }), context());
    expect(outcome.replies).toEqual(error('invalidMessage'));
  });

  it('lands Spike and Tilt at the target lock, as effects in lockAccepted, and clears incoming', () => {
    const room = withPlayer(playingRoom(2), 2, { incoming: 1, incomingCharges: ['tilt', 'spike'] });
    const draws = [4, 0, 6];
    const outcome = act(room, 2, nextLock(room, 2), () => draws.shift() ?? 0);
    expect(outcome.replies).toEqual([
      {
        type: 'lockAccepted',
        pieceIndex: 0,
        linesCleared: 0,
        effects: [
          { kind: 'rubbleRows', gapColumns: [4] },
          { kind: 'tilt', direction: -1 },
          { kind: 'spike', column: 6 },
        ],
      },
    ]);
    expect(outcome.broadcasts.map((broadcast) => broadcast.message.type)).toEqual(['boardChanged', 'incoming']);
    expect(outcome.broadcasts[1]).toEqual(only(2, { type: 'incoming', rows: 0, charges: [] }));
  });

  it('draws with the modulus of the bound', () => {
    const room = withPlayer(playingRoom(2), 2, { incomingCharges: ['spike', 'tilt'] });
    const draws = [27, 7];
    const outcome = act(room, 2, nextLock(room, 2), () => draws.shift() ?? 0);
    expect(outcome.replies).toMatchObject([
      {
        effects: [
          { kind: 'spike', column: 7 },
          { kind: 'tilt', direction: 1 },
        ],
      },
    ]);
  });
});

describe('roundChanges', () => {
  const round = (...players: Partial<RoundPlayer>[]): Round => {
    const base = newRound(SEED, [1, 2], START);
    return { ...base, players: base.players.map((p, index) => ({ ...p, ...players[index] })) };
  };

  it('sends nothing when the bank and incoming only differ by identity', () => {
    const before = round({ bank: ['rubble'], incomingCharges: ['tilt'] }, {});
    const after = round({ bank: ['rubble'], incomingCharges: ['tilt'] }, {});
    expect(roundChanges(before, after)).toEqual([]);
  });

  it('sends echoChanged only when Echo changes, and nothing for a new player with Echo off', () => {
    expect(roundChanges(round({}, {}), round({ echo: true }, {}))).toEqual([
      only(1, { type: 'echoChanged', armed: true }),
    ]);
    expect(roundChanges(round({ echo: true }, {}), round({ echo: false }, {}))).toEqual([
      only(1, { type: 'echoChanged', armed: false }),
    ]);
    expect(roundChanges(round({ echo: true }, {}), round({ echo: true }, {}))).toEqual([]);
    expect(roundChanges(null, round({}, {})).some((b) => b.message.type === 'echoChanged')).toBe(false);
  });

  it('sends bankChanged when the bank contents change, and only to that player', () => {
    expect(roundChanges(round({}, {}), round({ bank: ['spike'] }, {}))).toEqual([
      only(1, { type: 'bankChanged', bank: ['spike'] }),
    ]);
    expect(roundChanges(round({ bank: ['spike'] }, {}), round({ bank: [] }, {}))).toEqual([
      only(1, { type: 'bankChanged', bank: [] }),
    ]);
  });

  it('sends incoming with its charges when rows or charges change', () => {
    expect(roundChanges(round({}, {}), round({}, { incomingCharges: ['tilt'] }))).toEqual([
      only(2, { type: 'incoming', rows: 0, charges: ['tilt'] }),
    ]);
    expect(
      roundChanges(round({}, { incomingCharges: ['tilt'] }), round({}, { incoming: 2, incomingCharges: ['tilt'] })),
    ).toEqual([only(2, { type: 'incoming', rows: 2, charges: ['tilt'] })]);
  });

  it('sends a new round only the aims, since every bank and incoming is empty', () => {
    expect(roundChanges(null, round({}, {})).map((broadcast) => broadcast.message.type)).toEqual([
      'aimChanged',
      'aimChanged',
    ]);
  });

  it('sends a player new in the round their bank and incoming when they are not empty', () => {
    const after = round({ bank: ['tilt'], incoming: 1 }, {});
    expect(roundChanges(null, after).map((broadcast) => broadcast.message)).toEqual([
      { type: 'aimChanged', seat: 2 },
      { type: 'incoming', rows: 1, charges: [] },
      { type: 'bankChanged', bank: ['tilt'] },
      { type: 'aimChanged', seat: 1 },
    ]);
  });

  it('sends nothing when the round is over', () => {
    expect(roundChanges(round({}, {}), null)).toEqual([]);
  });
});
