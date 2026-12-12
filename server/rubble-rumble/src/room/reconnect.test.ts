import { describe, expect, it } from 'vitest';
import { encodeBoard } from '../../../../rubble-rumble/src/protocol/boardRows';
import {
  COUNTDOWN_MS,
  IN_ROUND_GRACE_MS,
  LOBBY_GRACE_MS,
  type ClientMessage,
  type Seat,
  type ServerMessage,
} from '../../../../rubble-rumble/src/protocol/messages';
import { createBoard } from '../../../../rubble-rumble/src/rules/cells';
import {
  closeWithError,
  handleDisconnect,
  handleLostConnections,
  handleMessage,
  holdsSeat,
  runDeadlines,
  type Broadcast,
  type ConnectionOutcome,
  type SocketState,
} from './connection';
import { roomStateMessage, type Room } from './room';
import { lockDeadline, MIN_PIECE_MS } from './round';
import { dropAtSpawn } from '../../test/spawnDrops';
import {
  CODE,
  START,
  contextAt,
  createText,
  joinText,
  rejoinText,
  roomAfter,
  seatedIn,
  send,
  tokenOf,
  welcomeToken,
} from '../../test/roomSupport';

/**
 * Reconnects, late joiners and the room's deadlines, through the same messages a page sends. Every
 * step names its time, so the rules' clock is explicit.
 */

const SEED = 99;
const draw = (): number => SEED;
const joining: SocketState = { kind: 'joining' };
const left: SocketState = { kind: 'left' };
const PLAY_AT = START + COUNTDOWN_MS;

const at = (now: number) => contextAt(now, draw);
const all = (message: ServerMessage): Broadcast => ({ message, to: { kind: 'everyone' } });
const only = (seat: Seat, message: ServerMessage): Broadcast => ({ message, to: { kind: 'only', seat } });

const act = (room: Room, seat: Seat, message: ClientMessage, now: number): ConnectionOutcome =>
  handleMessage(room, CODE, seatedIn(room, seat), send(message), at(now));

const roomWith = (count: number): Room => {
  let room = roomAfter(handleMessage(null, CODE, { kind: 'creating' }, createText('P1'), at(START - 10)));
  for (let n = 2; n <= count; n += 1) {
    room = roomAfter(handleMessage(room, CODE, joining, joinText(`P${n}`), at(START - 10)));
  }
  return room;
};

/** A room of `count` players with a round started at `START`: its countdown ends at `PLAY_AT`. */
const playingRoom = (count: number): Room => {
  let room = roomWith(count);
  for (let seat = 1; seat <= count; seat += 1) {
    room = roomAfter(act(room, seat as Seat, { type: 'setReady', ready: true }, START - 5));
  }
  return roomAfter(act(room, 1, { type: 'startRound' }, START));
};

const drop = (room: Room, seat: Seat, now: number): Room =>
  roomAfter(handleDisconnect(room, seatedIn(room, seat), now));

const rejoin = (room: Room, token: string, now: number): ConnectionOutcome =>
  handleMessage(room, CODE, joining, rejoinText(token), at(now));

const nextLock = (room: Room, seat: Seat): ClientMessage => {
  const player = room.round?.players.find((candidate) => candidate.seat === seat);
  const placement = player && dropAtSpawn(player.board, SEED, player.nextPieceIndex);
  if (!placement) {
    throw new Error(`seat ${seat} has nothing to lock`);
  }
  return { type: 'lock', ...placement };
};

const typesOf = (broadcasts: readonly Broadcast[]): readonly string[] => broadcasts.map((b) => b.message.type);

describe('rejoinRoom', () => {
  it('puts the socket back on the seat: a new token in welcome, roomState to all', () => {
    const room = drop(roomWith(2), 2, START);
    const oldToken = tokenOf(room, 2);
    const outcome = rejoin(room, oldToken, START + 1000);
    const token = welcomeToken(outcome);
    expect(token).not.toBe(oldToken);
    expect(outcome.socket).toEqual({ kind: 'seated', seat: 2, token });
    expect(outcome.replies).toEqual([{ type: 'welcome', roomCode: CODE, seat: 2, reconnectToken: token }]);
    expect(outcome.broadcasts).toEqual([all(roomStateMessage(roomAfter(outcome)))]);
    expect(roomStateMessage(roomAfter(outcome)).players[1]?.connected).toBe(true);
    expect(outcome.close).toBe(false);
  });

  it('takes the previous token once more, for a rejoin whose welcome was lost', () => {
    const room = roomWith(2);
    const first = tokenOf(room, 2);
    const lost = roomAfter(rejoin(room, first, START));
    const outcome = rejoin(lost, first, START + 1000);
    const token = welcomeToken(outcome);
    expect(outcome.socket).toEqual({ kind: 'seated', seat: 2, token });
    // The socket whose welcome was lost no longer holds the seat; this one does.
    expect(holdsSeat(roomAfter(outcome), outcome.socket)).toBe(true);
    expect(holdsSeat(roomAfter(outcome), seatedIn(lost, 2))).toBe(false);
  });

  it('gives roomNotFound and closes for a wrong token, one two rejoins old, another code or no room', () => {
    const room = roomWith(2);
    const used = tokenOf(room, 2);
    const once = roomAfter(rejoin(room, used, START));
    const after = roomAfter(rejoin(once, tokenOf(once, 2), START));
    for (const outcome of [
      rejoin(room, 'w'.repeat(22), START),
      rejoin(after, used, START),
      handleMessage(room, CODE, joining, rejoinText(tokenOf(room, 1), 'WXYZ'), at(START)),
      handleMessage(null, CODE, joining, rejoinText(used), at(START)),
    ]) {
      expect(outcome).toMatchObject({ socket: left, replies: [{ type: 'error', code: 'roomNotFound' }], close: true });
      expect(outcome.broadcasts).toEqual([]);
    }
  });

  it('refuses rejoinRoom on a socket to the create route', () => {
    const room = roomWith(1);
    const outcome = handleMessage(room, CODE, { kind: 'creating' }, rejoinText(tokenOf(room, 1)), at(START));
    expect(outcome).toMatchObject({ replies: [{ type: 'error', code: 'invalidMessage' }], close: true });
  });

  it('replaces a second tab: the old socket no longer holds the seat, and its close changes nothing', () => {
    const room = roomWith(2);
    const first = seatedIn(room, 2);
    const outcome = rejoin(room, tokenOf(room, 2), START);
    const after = roomAfter(outcome);
    expect(holdsSeat(after, first)).toBe(false);
    expect(holdsSeat(after, outcome.socket)).toBe(true);
    expect(handleDisconnect(after, first, START + 1)).toEqual({ room: after, broadcasts: [] });
    // Anything still on its way from the old socket is dropped, and the socket closed, without a word.
    expect(handleMessage(after, CODE, first, send({ type: 'setReady', ready: true }), at(START + 2))).toEqual({
      room: after,
      socket: left,
      replies: [],
      broadcasts: [],
      close: true,
    });
  });
});

describe('the snapshot for a player who joins or rejoins during a round', () => {
  it('lets a late joiner watch: roundSnapshot with no own round, then every board in the round', () => {
    const room = roomAfter(act(playingRoom(2), 1, nextLock(playingRoom(2), 1), PLAY_AT + 500));
    const outcome = handleMessage(room, CODE, joining, joinText('Late'), at(PLAY_AT + 1000));
    const after = roomAfter(outcome);
    expect(outcome.broadcasts).toEqual([
      all(roomStateMessage(after)),
      only(3, { type: 'roundSnapshot', seed: SEED, startsInMs: 0, own: null }),
      only(3, { type: 'boardChanged', seat: 1, board: encodeBoard(after.round?.players[0]?.board ?? []) }),
      only(3, { type: 'boardChanged', seat: 2, board: encodeBoard(createBoard()) }),
    ]);
    expect(roomStateMessage(after).players[2]).toMatchObject({ inRound: false, connected: true });
  });

  it('gives a player still in the round their own state, and the time left of the countdown', () => {
    const base = drop(playingRoom(2), 2, START + 1000);
    const room: Room = {
      ...base,
      round: base.round && {
        ...base.round,
        players: base.round.players.map((p) =>
          p.seat === 2 ? { ...p, bank: ['echo'], incoming: 2, incomingCharges: ['tilt'], echo: true } : p,
        ),
      },
    };
    const outcome = rejoin(room, tokenOf(room, 2), START + 2000);
    expect(outcome.broadcasts.slice(1)).toEqual([
      only(2, {
        type: 'roundSnapshot',
        seed: SEED,
        startsInMs: COUNTDOWN_MS - 2000,
        own: {
          pieceIndex: 0,
          linesCleared: 0,
          board: encodeBoard(createBoard()),
          bank: ['echo'],
          incoming: 2,
          incomingCharges: ['tilt'],
          echo: true,
          aim: 1,
        },
      }),
      only(2, { type: 'boardChanged', seat: 1, board: encodeBoard(createBoard()) }),
    ]);
  });

  it('sends nothing more in the lobby', () => {
    const outcome = handleMessage(roomWith(1), CODE, joining, joinText('Sam'), at(START));
    expect(typesOf(outcome.broadcasts)).toEqual(['roomState']);
  });
});

describe('locks and time', () => {
  it('refuses a lock during the countdown with tooSoon, and takes it after', () => {
    const room = playingRoom(2);
    expect(act(room, 1, nextLock(room, 1), PLAY_AT - 1).replies).toEqual([
      { type: 'lockRejected', pieceIndex: 0, reason: 'tooSoon', board: encodeBoard(createBoard()) },
    ]);
    expect(act(room, 1, nextLock(room, 1), PLAY_AT + MIN_PIECE_MS).replies[0]?.type).toBe('lockAccepted');
  });

  it('refuses a lock sooner than the time floor after the previous one', () => {
    const room = playingRoom(2);
    const first = roomAfter(act(room, 1, nextLock(room, 1), PLAY_AT + 1000));
    expect(act(first, 1, nextLock(first, 1), PLAY_AT + 1000 + MIN_PIECE_MS - 1).replies).toMatchObject([
      { type: 'lockRejected', pieceIndex: 1, reason: 'tooSoon' },
    ]);
  });
});

describe('runDeadlines', () => {
  it('does nothing before the first deadline, or with no room', () => {
    const room = playingRoom(2);
    expect(runDeadlines(room, PLAY_AT + 1000, draw)).toEqual({ room, broadcasts: [] });
    expect(runDeadlines(null, PLAY_AT, draw)).toEqual({ room: null, broadcasts: [] });
  });

  it('forces a lock when a deadline passes: forcedLock to the player, boardChanged to the rest', () => {
    const room = playingRoom(2);
    const deadline = Math.min(...(room.round?.players.map(lockDeadline) ?? []));
    const change = runDeadlines(room, deadline, draw);
    const after = roomAfter(change);
    const placement = dropAtSpawn(createBoard(), SEED, 0);
    if (placement === null) {
      throw new Error('piece 0 should spawn');
    }
    expect(change.broadcasts).toEqual([
      only(1, { type: 'forcedLock', ...placement, pieceIndex: 0, linesCleared: 0, effects: [] }),
      {
        message: { type: 'boardChanged', seat: 1, board: encodeBoard(after.round?.players[0]?.board ?? []) },
        to: { kind: 'allBut', seat: 1 },
      },
      only(2, { type: 'forcedLock', ...placement, pieceIndex: 0, linesCleared: 0, effects: [] }),
      {
        message: { type: 'boardChanged', seat: 2, board: encodeBoard(after.round?.players[1]?.board ?? []) },
        to: { kind: 'allBut', seat: 2 },
      },
    ]);
    // The next piece spawned at the forced lock: its deadline is a whole fall from now.
    expect(after.round?.players.map((p) => [p.nextPieceIndex, p.spawnedAt])).toEqual([
      [1, deadline],
      [1, deadline],
    ]);
  });

  it('takes a player lock that arrives before the alarm, and the deadline moves on', () => {
    const room = playingRoom(2);
    const first = room.round?.players[0];
    if (first === undefined) {
      throw new Error('expected a round');
    }
    const deadline = lockDeadline(first);
    const locked = roomAfter(act(room, 1, nextLock(room, 1), deadline - 1));
    expect(
      runDeadlines(locked, deadline, draw).broadcasts.filter((b) => b.to.kind === 'only' && b.to.seat === 1),
    ).toEqual([]);
  });

  it('pauses the deadline while a player is dropped and starts it again from their rejoin', () => {
    const dropped = drop(playingRoom(2), 2, PLAY_AT + 1000);
    const lateDeadline = PLAY_AT + 20_000;
    const back = roomAfter(rejoin(dropped, tokenOf(dropped, 2), lateDeadline));
    const player = back.round?.players[1];
    expect(player?.spawnedAt).toBe(lateDeadline);
    // Seat 1's deadline from the countdown comes first; seat 2's runs a whole fall from the rejoin.
    const change = runDeadlines(back, PLAY_AT + 25_000, draw);
    expect(typesOf(change.broadcasts.filter((b) => b.to.kind === 'only'))).toEqual(['forcedLock']);
    expect(roomAfter(change).round?.players[1]?.nextPieceIndex).toBe(0);
  });

  it('knocks out a player whose in-round grace passes: they keep seat and tally, and the round can end', () => {
    const dropped = drop(playingRoom(2), 2, PLAY_AT + 1000);
    const change = runDeadlines(dropped, PLAY_AT + 1000 + IN_ROUND_GRACE_MS, draw);
    const after = roomAfter(change);
    expect(typesOf(change.broadcasts)).toEqual(['forcedLock', 'boardChanged', 'roundOver', 'roomState']);
    expect(change.broadcasts[2]).toEqual(all({ type: 'roundOver', winner: 1 }));
    expect(roomStateMessage(after).players).toEqual([
      expect.objectContaining({ seat: 1, tally: 1, inRound: false, connected: true }),
      expect.objectContaining({ seat: 2, tally: 0, inRound: false, connected: false }),
    ]);
  });

  it('lets a player who rejoins after their knock-out watch the rest of the round', () => {
    const dropped = drop(playingRoom(3), 2, PLAY_AT + 1000);
    const out = roomAfter(runDeadlines(dropped, PLAY_AT + 1000 + IN_ROUND_GRACE_MS, draw));
    expect(out.round?.players.map((p) => p.seat)).toEqual([1, 3]);
    const back = rejoin(out, tokenOf(out, 2), PLAY_AT + 1000 + IN_ROUND_GRACE_MS + 1);
    expect(back.broadcasts[1]).toEqual(only(2, { type: 'roundSnapshot', seed: SEED, startsInMs: 0, own: null }));
  });

  it('frees the seat 120 s after the drop, and empties the room after the last one', () => {
    const room = drop(roomWith(2), 2, START);
    expect(runDeadlines(room, START + LOBBY_GRACE_MS - 1, draw).room).toBe(room);
    const change = runDeadlines(room, START + LOBBY_GRACE_MS, draw);
    expect(roomAfter(change).players.map((p) => p.seat)).toEqual([1]);
    expect(change.broadcasts).toEqual([all(roomStateMessage(roomAfter(change)))]);
    const alone = drop(roomAfter(change), 1, START + LOBBY_GRACE_MS);
    expect(runDeadlines(alone, START + 2 * LOBBY_GRACE_MS, draw)).toEqual({ room: null, broadcasts: [] });
  });

  it('refuses a rejoin once the seat has been freed', () => {
    const room = drop(roomWith(2), 2, START);
    const token = tokenOf(room, 2);
    const freed = roomAfter(runDeadlines(room, START + LOBBY_GRACE_MS, draw));
    expect(rejoin(freed, token, START + LOBBY_GRACE_MS).replies).toEqual([{ type: 'error', code: 'roomNotFound' }]);
  });
});

describe('closeWithError', () => {
  it('sends the error, closes, and drops a seated player into grace', () => {
    const room = roomWith(2);
    const outcome = closeWithError(room, seatedIn(room, 2), 'rateLimited', START);
    expect(outcome).toMatchObject({ socket: left, replies: [{ type: 'error', code: 'rateLimited' }], close: true });
    expect(roomAfter(outcome).players[1]?.disconnectedAt).toBe(START);
    expect(outcome.broadcasts).toEqual([all(roomStateMessage(roomAfter(outcome)))]);
  });

  it('only closes a socket with no seat', () => {
    const room = roomWith(1);
    expect(closeWithError(room, joining, 'rateLimited', START)).toEqual({
      room,
      socket: left,
      replies: [{ type: 'error', code: 'rateLimited' }],
      broadcasts: [],
      close: true,
    });
  });
});

describe('handleLostConnections', () => {
  it('drops the players with no live socket after an eviction and tells the rest', () => {
    const room = roomWith(2);
    const change = handleLostConnections(room, new Set([tokenOf(room, 1)]), START);
    expect(roomStateMessage(roomAfter(change)).players.map((p) => p.connected)).toEqual([true, false]);
    expect(change.broadcasts).toEqual([all(roomStateMessage(roomAfter(change)))]);
    expect(handleLostConnections(room, new Set([tokenOf(room, 1), tokenOf(room, 2)]), START)).toEqual({
      room,
      broadcasts: [],
    });
  });
});
