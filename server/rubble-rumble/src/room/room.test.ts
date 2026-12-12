import { describe, expect, it } from 'vitest';
import type { ChargeKind } from '../../../../rubble-rumble/src/rules/cells';
import type { Seat } from '../../../../rubble-rumble/src/protocol/messages';
import { COUNTDOWN_MS, IN_ROUND_GRACE_MS, LOBBY_GRACE_MS } from '../../../../rubble-rumble/src/protocol/messages';
import {
  createRoom,
  dropLostConnections,
  dropPlayer,
  forceLockInRound,
  knockOut,
  nextDeadline,
  isCurrentRoom,
  needsSweep,
  rejoinRoom,
  cycleInRound,
  fireInRound,
  joinRoom,
  leaveRoom,
  lockInRound,
  roomStateMessage,
  setReady,
  startRound,
  type LockOutcome,
  type Room,
} from './room';
import { LOCK_GRACE_MS, lockDeadline, newRound } from './round';
import { dropAtSpawn } from '../../test/spawnDrops';

const SEED = 777;
const NOW = 1_000_000;
/** Each player's token in these tests is named after them. */
const tokenFor = (name: string): string => `tok-${name}`.padEnd(22, '_');

const player = (seat: Seat, name: string, extra: { ready?: boolean; tally?: number } = {}) => ({
  seat,
  name,
  ready: false,
  tally: 0,
  reconnectToken: tokenFor(name),
  previousToken: null,
  disconnectedAt: null,
  ...extra,
});

const seatOrThrow = (room: Room, name: string): Room => {
  const outcome = joinRoom(room, name, tokenFor(name));
  if (outcome.type !== 'seated') {
    throw new Error(`expected ${name} to be seated`);
  }
  return outcome.room;
};

const roomOf = (...names: string[]): Room => {
  const [first = 'Host', ...rest] = names;
  return rest.reduce(seatOrThrow, createRoom('ABCD', first, tokenFor(first)));
};

const leftOrThrow = (room: Room, seat: Seat): Room => {
  const outcome = leaveRoom(room, seat);
  if (outcome.type !== 'left') {
    throw new Error('expected the room to stay open');
  }
  return outcome.room;
};

describe('createRoom', () => {
  it('seats the creator in seat 1 as host', () => {
    expect(createRoom('ABCD', 'Paul', tokenFor('Paul'))).toEqual({
      code: 'ABCD',
      hostSeat: 1,
      players: [player(1, 'Paul')],
      round: null,
    });
  });
});

describe('joinRoom', () => {
  it('takes the lowest free seat and keeps players in seat order', () => {
    const room = leftOrThrow(roomOf('A', 'B', 'C'), 2);
    const outcome = joinRoom(room, 'D', tokenFor('D'));
    expect(outcome).toEqual({
      type: 'seated',
      seat: 2,
      room: {
        code: 'ABCD',
        hostSeat: 1,
        players: [player(1, 'A'), player(2, 'D'), player(3, 'C')],
        round: null,
      },
    });
  });

  it('refuses a seventh player', () => {
    const full = roomOf('A', 'B', 'C', 'D', 'E', 'F');
    expect(full.players.map((player) => player.seat)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(joinRoom(full, 'G', tokenFor('G'))).toEqual({ type: 'refused', code: 'roomFull' });
  });

  it('does not change the room it was given', () => {
    const room = createRoom('ABCD', 'A', tokenFor('A'));
    joinRoom(room, 'B', tokenFor('B'));
    expect(room.players).toHaveLength(1);
  });
});

describe('leaveRoom', () => {
  it('frees the seat and keeps the host when someone else leaves', () => {
    expect(leftOrThrow(roomOf('A', 'B', 'C'), 2)).toEqual({
      code: 'ABCD',
      hostSeat: 1,
      players: [player(1, 'A'), player(3, 'C')],
      round: null,
    });
  });

  it('hands the host to the next taken seat after the host', () => {
    const room = leftOrThrow(roomOf('A', 'B', 'C', 'D'), 2);
    expect(leftOrThrow(room, 1).hostSeat).toBe(3);
  });

  it('wraps round to the lowest seat when the host sat last', () => {
    const room = leftOrThrow(leftOrThrow(roomOf('A', 'B', 'C'), 1), 2);
    const rejoined = seatOrThrow(seatOrThrow(room, 'D'), 'E');
    expect(rejoined.hostSeat).toBe(3);
    expect(leftOrThrow(rejoined, 3).hostSeat).toBe(1);
  });

  it('empties the room when the last player leaves', () => {
    expect(leaveRoom(createRoom('ABCD', 'A', tokenFor('A')), 1)).toEqual({ type: 'emptied' });
  });

  it('changes nothing for a free seat', () => {
    const room = roomOf('A', 'B');
    const outcome = leaveRoom(room, 5);
    expect(outcome).toEqual({ type: 'left', room, roundEnd: null });
    expect(outcome.type === 'left' && outcome.room).toBe(room);
  });
});

/** A room of the named players, all ready, with a round started by the host. */
const playingRoom = (...names: string[]): Room => {
  let room = roomOf(...names);
  for (const { seat } of room.players) {
    room = setReady(room, seat, true);
  }
  const started = startRound(room, 1, SEED, NOW);
  if (started.type !== 'started') {
    throw new Error('expected the round to start');
  }
  return started.room;
};

/** Hard-drops seat's pieces at spawn until they are knocked out, returning the final outcome. */
const topOut = (start: Room, seat: Seat): Extract<LockOutcome, { type: 'accepted' }> => {
  let room = start;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const board = room.round?.players.find((candidate) => candidate.seat === seat);
    const placement = board && dropAtSpawn(board.board, SEED, board.nextPieceIndex);
    if (!placement) {
      throw new Error('seat is not in the round');
    }
    const outcome = lockInRound(room, seat, placement, () => 0, NOW + 10_000 + attempt * 1000);
    if (outcome.type !== 'accepted') {
      throw new Error(`expected accepted, got ${outcome.type}`);
    }
    if (outcome.knockedOut) {
      return outcome;
    }
    room = outcome.room;
  }
  throw new Error('never knocked out');
};

describe('setReady', () => {
  it('marks one player ready and back, in any phase', () => {
    const room = setReady(roomOf('A', 'B'), 2, true);
    expect(room.players.map((candidate) => candidate.ready)).toEqual([false, true]);
    expect(setReady(room, 2, false).players.map((candidate) => candidate.ready)).toEqual([false, false]);
    const playing = setReady(playingRoom('A', 'B'), 1, true);
    expect(playing.players[0]?.ready).toBe(true);
  });

  it('returns the same room when the flag is unchanged', () => {
    const room = roomOf('A', 'B');
    expect(setReady(room, 2, false)).toBe(room);
    const ready = setReady(room, 2, true);
    expect(setReady(ready, 2, true)).toBe(ready);
  });
});

describe('startRound', () => {
  const readyRoom = (...names: string[]): Room =>
    roomOf(...names).players.reduce((room, { seat }) => setReady(room, seat, true), roomOf(...names));

  it('refuses a seat that is not the host with notHost', () => {
    expect(startRound(readyRoom('A', 'B'), 2, SEED, NOW)).toEqual({ type: 'refused', code: 'notHost' });
  });

  it('refuses a lone player with cannotStart', () => {
    expect(startRound(readyRoom('A'), 1, SEED, NOW)).toEqual({ type: 'refused', code: 'cannotStart' });
  });

  it('refuses while someone is not ready, the host included', () => {
    expect(startRound(setReady(readyRoom('A', 'B'), 2, false), 1, SEED, NOW)).toEqual({
      type: 'refused',
      code: 'cannotStart',
    });
    expect(startRound(setReady(readyRoom('A', 'B'), 1, false), 1, SEED, NOW)).toEqual({
      type: 'refused',
      code: 'cannotStart',
    });
  });

  it('refuses in the middle of a round', () => {
    const playing = playingRoom('A', 'B');
    const ready = playing.players.reduce((room, { seat }) => setReady(room, seat, true), playing);
    expect(startRound(ready, 1, SEED, NOW)).toEqual({ type: 'refused', code: 'cannotStart' });
  });

  it('puts every player in the round and clears the ready flags', () => {
    const started = startRound(readyRoom('A', 'B', 'C'), 1, SEED, NOW);
    if (started.type !== 'started') {
      throw new Error('expected the round to start');
    }
    expect(started.room.players.map((candidate) => candidate.ready)).toEqual([false, false, false]);
    expect(started.room.round?.seed).toBe(SEED);
    expect(started.room.round?.players.map((candidate) => candidate.seat)).toEqual([1, 2, 3]);
  });
});

describe('a round in a room', () => {
  it('leaves a late joiner seated but out of the round', () => {
    const joined = joinRoom(playingRoom('A', 'B'), 'Late', tokenFor('Late'));
    if (joined.type !== 'seated') {
      throw new Error('expected a seat');
    }
    const message = roomStateMessage(joined.room);
    expect(message.players.map((candidate) => candidate.inRound)).toEqual([true, true, false]);
    expect(joined.room.round?.players).toHaveLength(2);
  });

  it('ignores a lock when there is no round or the seat is not in it', () => {
    const room = roomOf('A', 'B');
    expect(lockInRound(room, 1, { pieceIndex: 0, rotation: 0, row: 0, col: 0 }, () => 0, NOW + 10_000)).toEqual({
      type: 'ignored',
    });
    const playing = playingRoom('A', 'B');
    const joined = joinRoom(playing, 'Late', tokenFor('Late'));
    if (joined.type !== 'seated') {
      throw new Error('expected a seat');
    }
    expect(
      lockInRound(joined.room, joined.seat, { pieceIndex: 0, rotation: 0, row: 0, col: 0 }, () => 0, NOW + 10_000),
    ).toEqual({
      type: 'ignored',
    });
  });

  it('ends the round with the other player as winner when one of two is knocked out', () => {
    const outcome = topOut(playingRoom('A', 'B'), 2);
    expect(outcome.roundEnd).toEqual({ winner: 1 });
    expect(outcome.room.round).toBeNull();
    expect(outcome.room.players.map((candidate) => candidate.tally)).toEqual([1, 0]);
    expect(roomStateMessage(outcome.room).phase).toBe('lobby');
  });

  it('goes on when one of three is knocked out', () => {
    const outcome = topOut(playingRoom('A', 'B', 'C'), 2);
    expect(outcome.roundEnd).toBeNull();
    expect(outcome.room.round?.players.map((candidate) => candidate.seat)).toEqual([1, 3]);
    const message = roomStateMessage(outcome.room);
    expect(message.phase).toBe('playing');
    expect(message.players.map((candidate) => candidate.inRound)).toEqual([true, false, true]);
  });

  it('counts leaving as being knocked out, handing the win to the last one', () => {
    const outcome = leaveRoom(playingRoom('A', 'B'), 1);
    if (outcome.type !== 'left') {
      throw new Error('expected the room to stay open');
    }
    expect(outcome.roundEnd).toEqual({ winner: 2 });
    expect(outcome.room.round).toBeNull();
    expect(outcome.room.hostSeat).toBe(2);
    expect(outcome.room.players).toEqual([player(2, 'B', { tally: 1 })]);
  });

  it('keeps a three-player round going when one leaves', () => {
    const outcome = leaveRoom(playingRoom('A', 'B', 'C'), 3);
    expect(outcome).toMatchObject({ type: 'left', roundEnd: null });
  });

  it('still hands the win to the last player in the round when a late joiner is seated', () => {
    const joined = joinRoom(playingRoom('A', 'B'), 'Late', tokenFor('Late'));
    if (joined.type !== 'seated') {
      throw new Error('expected a seat');
    }
    const afterFirst = leaveRoom(joined.room, 1);
    expect(afterFirst).toMatchObject({ type: 'left', roundEnd: { winner: 2 } });
  });

  it('ends a round with no winner when the last player in it leaves', () => {
    const lone: Room = { ...roomOf('A', 'B'), round: newRound(SEED, [1], NOW) };
    const outcome = leaveRoom(lone, 1);
    expect(outcome).toMatchObject({ type: 'left', roundEnd: { winner: null } });
    if (outcome.type === 'left') {
      expect(outcome.room.round).toBeNull();
      expect(outcome.room.players.map((candidate) => candidate.tally)).toEqual([0]);
    }
  });
});

describe('roomStateMessage', () => {
  it('describes the room', () => {
    expect(roomStateMessage(roomOf('A', 'B'))).toEqual({
      type: 'roomState',
      roomCode: 'ABCD',
      hostSeat: 1,
      phase: 'lobby',
      players: [
        { seat: 1, name: 'A', ready: false, tally: 0, inRound: false, connected: true },
        { seat: 2, name: 'B', ready: false, tally: 0, inRound: false, connected: true },
      ],
    });
  });

  it('shows the playing phase and who is in the round', () => {
    const message = roomStateMessage(playingRoom('A', 'B'));
    expect(message.phase).toBe('playing');
    expect(message.players.map((candidate) => candidate.inRound)).toEqual([true, true]);
  });
});

describe('charges in a room', () => {
  const armed = (bank: readonly ChargeKind[]): Room => {
    const room = playingRoom('Ann', 'Bo');
    return {
      ...room,
      round: room.round && {
        ...room.round,
        players: room.round.players.map((p) => (p.seat === 1 ? { ...p, bank } : p)),
      },
    };
  };
  const bankOf = (room: Room, seat: Seat): readonly ChargeKind[] =>
    room.round?.players.find((p) => p.seat === seat)?.bank ?? [];

  it('fires the front charge at the aim', () => {
    const room = fireInRound(armed(['rubble', 'tilt']), 1, 'aim');
    expect(bankOf(room, 1)).toEqual(['tilt']);
    expect(room.round?.players.find((p) => p.seat === 2)?.incoming).toBe(1);
  });

  it('cycles the bank', () => {
    expect(bankOf(cycleInRound(armed(['rubble', 'tilt']), 1), 1)).toEqual(['tilt', 'rubble']);
  });

  it('returns the same room when there is no round or nothing changes', () => {
    const lobby = roomOf('Ann', 'Bo');
    expect(fireInRound(lobby, 1, 'aim')).toBe(lobby);
    expect(cycleInRound(lobby, 1)).toBe(lobby);
    const empty = armed([]);
    expect(fireInRound(empty, 1, 'aim')).toBe(empty);
    expect(cycleInRound(empty, 1)).toBe(empty);
    const one = armed(['spike']);
    expect(fireInRound(one, 1, 'self')).toBe(one);
    expect(cycleInRound(one, 1)).toBe(one);
    expect(fireInRound(one, 5, 'aim')).toBe(one);
  });

  it('ignores a seat that was knocked out while the round goes on', () => {
    const out = topOut(playingRoom('Ann', 'Bo', 'Cy'), 2);
    expect(out.room.round).not.toBeNull();
    expect(fireInRound(out.room, 2, 'aim')).toBe(out.room);
    expect(cycleInRound(out.room, 2)).toBe(out.room);
  });
});

const rejoinedOrThrow = (room: Room, token: string, newToken: string, now = NOW): Room => {
  const outcome = rejoinRoom(room, token, newToken, now);
  if (outcome.type !== 'rejoined') {
    throw new Error('expected a rejoin');
  }
  return outcome.room;
};

const connectedOf = (room: Room): readonly boolean[] => roomStateMessage(room).players.map((p) => p.connected);

describe('dropping and rejoining', () => {
  it('keeps a dropped player seated, marked disconnected, with the time of the drop', () => {
    const room = dropPlayer(roomOf('A', 'B'), 2, NOW);
    expect(room.players[1]).toEqual({ ...player(2, 'B'), disconnectedAt: NOW });
    expect(connectedOf(room)).toEqual([true, false]);
  });

  it('returns the same room for a free seat or a player already dropped', () => {
    const room = dropPlayer(roomOf('A', 'B'), 2, NOW);
    expect(dropPlayer(room, 2, NOW + 5)).toBe(room);
    expect(dropPlayer(room, 4, NOW)).toBe(room);
  });

  it('puts a player back on their seat with the right token, connected, with a new token', () => {
    const room = rejoinedOrThrow(dropPlayer(roomOf('A', 'B'), 2, NOW), tokenFor('B'), 'fresh');
    expect(room.players[1]).toEqual({ ...player(2, 'B'), reconnectToken: 'fresh', previousToken: tokenFor('B') });
    expect(rejoinRoom(room, 'fresh', 'again', NOW)).toMatchObject({ type: 'rejoined', seat: 2 });
  });

  it('refuses a wrong token', () => {
    expect(rejoinRoom(roomOf('A', 'B'), 'nobody', 'fresh', NOW)).toEqual({ type: 'refused', code: 'roomNotFound' });
  });

  it('takes the previous token too, so a rejoin whose welcome was lost can be tried again', () => {
    const lost = rejoinedOrThrow(dropPlayer(roomOf('A', 'B'), 2, NOW), tokenFor('B'), 'lost-welcome');
    const again = rejoinRoom(lost, tokenFor('B'), 'second', NOW + 1);
    expect(again).toMatchObject({ type: 'rejoined', seat: 2 });
    if (again.type === 'rejoined') {
      expect(again.room.players[1]).toMatchObject({ reconnectToken: 'second', previousToken: tokenFor('B') });
    }
  });

  it('refuses a token two rejoins old', () => {
    const once = rejoinedOrThrow(roomOf('A', 'B'), tokenFor('B'), 'one');
    const twice = rejoinedOrThrow(once, 'one', 'two');
    expect(rejoinRoom(twice, tokenFor('B'), 'three', NOW)).toEqual({ type: 'refused', code: 'roomNotFound' });
    expect(rejoinRoom(twice, 'one', 'three', NOW)).toMatchObject({ type: 'rejoined' });
  });

  it('keeps the seat on the current token only, so the replaced socket is still retired', () => {
    const rejoined = rejoinedOrThrow(roomOf('A', 'B'), tokenFor('B'), 'fresh');
    expect(rejoined.players[1]?.reconnectToken).toBe('fresh');
    expect(rejoined.players[1]?.previousToken).toBe(tokenFor('B'));
  });

  it('lets a connected player rejoin (a second tab): the seat takes the new token', () => {
    const room = rejoinedOrThrow(roomOf('A', 'B'), tokenFor('A'), 'tab-two');
    expect(room.players[0]?.reconnectToken).toBe('tab-two');
    expect(connectedOf(room)).toEqual([true, true]);
  });

  it('drops every connected player whose token no live socket carries', () => {
    const room = dropPlayer(roomOf('A', 'B', 'C'), 3, NOW - 50);
    const loaded = dropLostConnections(room, new Set([tokenFor('B')]), NOW);
    expect(loaded.players.map((p) => p.disconnectedAt)).toEqual([NOW, null, NOW - 50]);
    expect(loaded.hostSeat).toBe(2);
    expect(dropLostConnections(room, new Set([tokenFor('A'), tokenFor('B')]), NOW)).toBe(room);
  });
});

describe('needsSweep', () => {
  it('is false with no room, and for a lobby where everyone is connected', () => {
    expect(needsSweep(null)).toBe(false);
    expect(needsSweep(roomOf('A', 'B'))).toBe(false);
  });

  it('is true while a round is on', () => {
    expect(needsSweep(playingRoom('A', 'B'))).toBe(true);
  });

  it('is true while a seat is dropped, and false again once it rejoins', () => {
    const dropped = dropPlayer(roomOf('A', 'B'), 2, NOW);
    expect(needsSweep(dropped)).toBe(true);
    expect(needsSweep(rejoinedOrThrow(dropped, tokenFor('B'), 'fresh'))).toBe(false);
  });
});

describe('isCurrentRoom', () => {
  it('accepts a room of the current shape, in the lobby or in a round', () => {
    expect(isCurrentRoom(roomOf('A', 'B'))).toBe(true);
    expect(isCurrentRoom(playingRoom('A', 'B'))).toBe(true);
  });

  it('refuses a room whose player lacks reconnectToken, previousToken or disconnectedAt', () => {
    const room = roomOf('A', 'B');
    const [first = player(1, 'A'), ...rest] = room.players;
    const { reconnectToken, ...noToken } = first;
    const { previousToken, ...noPrevious } = first;
    const { disconnectedAt, ...noDisconnected } = first;
    for (const old of [noToken, noPrevious, noDisconnected]) {
      expect(isCurrentRoom({ ...room, players: [old, ...rest] })).toBe(false);
    }
  });

  it('refuses a round that lacks startsAt, or a round player that lacks linesCleared or spawnedAt', () => {
    const { round, ...room } = playingRoom('A', 'B');
    expect(round).not.toBeNull();
    if (round === null) {
      return;
    }
    const { startsAt, ...noStart } = round;
    expect(isCurrentRoom({ ...room, round: noStart })).toBe(false);
    const [first, ...others] = round.players;
    if (first === undefined) {
      throw new Error('expected a player in the round');
    }
    const { linesCleared, ...noLines } = first;
    const { spawnedAt, ...noSpawn } = first;
    expect(isCurrentRoom({ ...room, round: { ...round, players: [noLines, ...others] } })).toBe(false);
    expect(isCurrentRoom({ ...room, round: { ...round, players: [noSpawn, ...others] } })).toBe(false);
  });
});

describe('host hand-over', () => {
  it('passes the host to the next connected seat when the host drops, skipping dropped ones', () => {
    const room = dropPlayer(roomOf('A', 'B', 'C', 'D'), 2, NOW);
    expect(dropPlayer(room, 1, NOW).hostSeat).toBe(3);
  });

  it('wraps round to the lowest connected seat', () => {
    const room = leftOrThrow(roomOf('A', 'B', 'C'), 1);
    const back = seatOrThrow(room, 'D');
    expect(back.hostSeat).toBe(2);
    expect(dropPlayer(dropPlayer(back, 3, NOW), 2, NOW).hostSeat).toBe(1);
  });

  it('keeps the host where it is when nobody else is connected', () => {
    const room = dropPlayer(roomOf('A', 'B'), 2, NOW);
    expect(dropPlayer(room, 1, NOW).hostSeat).toBe(1);
  });

  it('does not give the host back to a host who rejoins', () => {
    const room = dropPlayer(roomOf('A', 'B'), 1, NOW);
    expect(room.hostSeat).toBe(2);
    expect(rejoinedOrThrow(room, tokenFor('A'), 'fresh').hostSeat).toBe(2);
  });

  it('gives the host to a player who connects while the host is not connected', () => {
    const alone = dropPlayer(dropPlayer(roomOf('A', 'B', 'C'), 2, NOW), 1, NOW);
    expect(alone.hostSeat).toBe(3);
    const empty = dropPlayer(alone, 3, NOW);
    expect(empty.hostSeat).toBe(3);
    expect(rejoinedOrThrow(empty, tokenFor('B'), 'fresh').hostSeat).toBe(2);
    const joined = joinRoom(empty, 'D', tokenFor('D'));
    expect(joined).toMatchObject({ type: 'seated', seat: 4, room: { hostSeat: 4 } });
  });

  it('passes the host on leave to the next connected seat, or the next taken one if none is connected', () => {
    const room = dropPlayer(roomOf('A', 'B', 'C'), 2, NOW);
    expect(leftOrThrow(room, 1).hostSeat).toBe(3);
    expect(leftOrThrow(dropPlayer(room, 3, NOW), 1).hostSeat).toBe(2);
  });

  it('keeps a dropped seat taken for a joiner', () => {
    const full = dropPlayer(roomOf('A', 'B', 'C', 'D', 'E', 'F'), 3, NOW);
    expect(joinRoom(full, 'G', tokenFor('G'))).toEqual({ type: 'refused', code: 'roomFull' });
  });
});

describe('starting with dropped players', () => {
  const readyAll = (room: Room): Room => room.players.reduce((next, { seat }) => setReady(next, seat, true), room);

  it('needs 2 connected players', () => {
    const room = dropPlayer(readyAll(roomOf('A', 'B')), 2, NOW);
    expect(startRound(room, 1, SEED, NOW)).toEqual({ type: 'refused', code: 'cannotStart' });
  });

  it('waits only for connected players to be ready, and leaves dropped ones out of the round', () => {
    const room = dropPlayer(setReady(setReady(roomOf('A', 'B', 'C'), 1, true), 3, true), 2, NOW);
    const started = startRound(room, 1, SEED, NOW);
    if (started.type !== 'started') {
      throw new Error('expected the round to start');
    }
    expect(started.room.round?.players.map((p) => p.seat)).toEqual([1, 3]);
    expect(started.room.round?.startsAt).toBe(NOW + COUNTDOWN_MS);
    expect(started.room.round?.players.map((p) => p.spawnedAt)).toEqual([NOW + COUNTDOWN_MS, NOW + COUNTDOWN_MS]);
    expect(roomStateMessage(started.room).players.map((p) => p.inRound)).toEqual([true, false, true]);
  });
});

describe('a dropped player in a round', () => {
  it('has their piece spawn again when they rejoin, if still in the round', () => {
    const room = dropPlayer(playingRoom('A', 'B'), 2, NOW + 8000);
    const back = rejoinedOrThrow(room, tokenFor('B'), 'fresh', NOW + 9000);
    expect(back.round?.players.map((p) => p.spawnedAt)).toEqual([NOW + COUNTDOWN_MS, NOW + 9000]);
  });

  it('is knocked out keeping seat and tally, which can end the round', () => {
    const room = dropPlayer(playingRoom('A', 'B'), 2, NOW + 8000);
    const players = room.players.map((p) => (p.seat === 2 ? { ...p, tally: 3 } : p));
    const out = knockOut({ ...room, players }, 2);
    expect(out.roundEnd).toEqual({ winner: 1 });
    expect(out.room.players.map((p) => [p.seat, p.tally])).toEqual([
      [1, 1],
      [2, 3],
    ]);
    expect(knockOut(out.room, 2).room).toBe(out.room);
  });
});

describe('nextDeadline', () => {
  it('is null for a lobby where everyone is connected', () => {
    expect(nextDeadline(roomOf('A', 'B'))).toBeNull();
  });

  it('is the earliest lock deadline of the connected players in a round', () => {
    const room = playingRoom('A', 'B');
    const first = room.round?.players[0];
    if (first === undefined) {
      throw new Error('expected a round');
    }
    expect(nextDeadline(room)).toEqual({ kind: 'forcedLock', seat: 1, at: lockDeadline(first) });
    expect(nextDeadline(room)?.at).toBe(NOW + COUNTDOWN_MS + 22_000 + LOCK_GRACE_MS);
  });

  it('pauses the lock deadline of a dropped player and knocks them out after the in-round grace', () => {
    const room = dropPlayer(dropPlayer(playingRoom('A', 'B'), 1, NOW + 5000), 2, NOW + 6000);
    expect(nextDeadline(room)).toEqual({ kind: 'knockOut', seat: 1, at: NOW + 5000 + IN_ROUND_GRACE_MS });
  });

  it('frees a dropped seat after the lobby grace once they are not in a round', () => {
    const room = dropPlayer(roomOf('A', 'B'), 2, NOW);
    expect(nextDeadline(room)).toEqual({ kind: 'freeSeat', seat: 2, at: NOW + LOBBY_GRACE_MS });
    const out = knockOut(dropPlayer(playingRoom('A', 'B', 'C'), 2, NOW + 5000), 2).room;
    expect(out.round?.players).toHaveLength(2);
    const deadlines = [nextDeadline(out)?.kind];
    expect(deadlines).toEqual(['forcedLock']);
    const onlyDropped = dropPlayer(dropPlayer(out, 1, NOW + 6000), 3, NOW + 6000);
    const knockedOut = knockOut(knockOut(onlyDropped, 1).room, 3).room;
    expect(nextDeadline(knockedOut)).toEqual({ kind: 'freeSeat', seat: 2, at: NOW + 5000 + LOBBY_GRACE_MS });
  });
});

describe('forceLockInRound', () => {
  it('locks the piece hard-dropped from its spawn, with no time floor', () => {
    const room = playingRoom('A', 'B');
    const forced = forceLockInRound(room, 2, () => 0, NOW);
    const expected = dropAtSpawn(room.round?.players[1]?.board ?? [], SEED, 0);
    expect(forced).toMatchObject({ type: 'accepted', pieceIndex: 0, placement: expected, knockedOut: false });
    expect(forced?.room.round?.players[1]).toMatchObject({ nextPieceIndex: 1, spawnedAt: NOW });
  });

  it('is null for a seat with no round', () => {
    expect(forceLockInRound(roomOf('A', 'B'), 1, () => 0, NOW)).toBeNull();
  });
});
