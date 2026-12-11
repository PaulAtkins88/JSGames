import { describe, expect, it } from 'vitest';
import type { ChargeKind } from '../../../../rubble-rumble/src/rules/cells';
import type { Seat } from '../../../../rubble-rumble/src/protocol/messages';
import {
  createRoom,
  cycleInRound,
  fireInRound,
  joinRoom,
  keepSeats,
  leaveRoom,
  lockInRound,
  roomStateMessage,
  setReady,
  startRound,
  type LockOutcome,
  type Room,
} from './room';
import { newRound } from './round';
import { dropAtSpawn } from '../../test/spawnDrops';

const SEED = 777;
const player = (seat: Seat, name: string, extra: { ready?: boolean; tally?: number } = {}) => ({
  seat,
  name,
  ready: false,
  tally: 0,
  ...extra,
});

const seatOrThrow = (room: Room, name: string): Room => {
  const outcome = joinRoom(room, name);
  if (outcome.type !== 'seated') {
    throw new Error(`expected ${name} to be seated`);
  }
  return outcome.room;
};

const roomOf = (...names: string[]): Room => {
  const [first = 'Host', ...rest] = names;
  return rest.reduce(seatOrThrow, createRoom('ABCD', first));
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
    expect(createRoom('ABCD', 'Paul')).toEqual({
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
    const outcome = joinRoom(room, 'D');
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
    expect(joinRoom(full, 'G')).toEqual({ type: 'refused', code: 'roomFull' });
  });

  it('does not change the room it was given', () => {
    const room = createRoom('ABCD', 'A');
    joinRoom(room, 'B');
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
    expect(leaveRoom(createRoom('ABCD', 'A'), 1)).toEqual({ type: 'emptied' });
  });

  it('changes nothing for a free seat', () => {
    const room = roomOf('A', 'B');
    const outcome = leaveRoom(room, 5);
    expect(outcome).toEqual({ type: 'left', room, roundEnd: null });
    expect(outcome.type === 'left' && outcome.room).toBe(room);
  });
});

describe('keepSeats', () => {
  it('drops every seat not in the set, handing on the host', () => {
    expect(keepSeats(roomOf('A', 'B', 'C'), new Set([3] as const))).toEqual({
      code: 'ABCD',
      hostSeat: 3,
      players: [player(3, 'C')],
      round: null,
    });
  });

  it('keeps the room as it was when every seat is live', () => {
    const room = roomOf('A', 'B');
    expect(keepSeats(room, new Set([1, 2] as const))).toEqual(room);
  });

  it('gives null when no seat is live', () => {
    expect(keepSeats(roomOf('A', 'B'), new Set())).toBeNull();
  });
});

/** A room of the named players, all ready, with a round started by the host. */
const playingRoom = (...names: string[]): Room => {
  let room = roomOf(...names);
  for (const { seat } of room.players) {
    room = setReady(room, seat, true);
  }
  const started = startRound(room, 1, SEED);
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
    const outcome = lockInRound(room, seat, placement, () => 0);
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
    expect(startRound(readyRoom('A', 'B'), 2, SEED)).toEqual({ type: 'refused', code: 'notHost' });
  });

  it('refuses a lone player with cannotStart', () => {
    expect(startRound(readyRoom('A'), 1, SEED)).toEqual({ type: 'refused', code: 'cannotStart' });
  });

  it('refuses while someone is not ready, the host included', () => {
    expect(startRound(setReady(readyRoom('A', 'B'), 2, false), 1, SEED)).toEqual({
      type: 'refused',
      code: 'cannotStart',
    });
    expect(startRound(setReady(readyRoom('A', 'B'), 1, false), 1, SEED)).toEqual({
      type: 'refused',
      code: 'cannotStart',
    });
  });

  it('refuses in the middle of a round', () => {
    const playing = playingRoom('A', 'B');
    const ready = playing.players.reduce((room, { seat }) => setReady(room, seat, true), playing);
    expect(startRound(ready, 1, SEED)).toEqual({ type: 'refused', code: 'cannotStart' });
  });

  it('puts every player in the round and clears the ready flags', () => {
    const started = startRound(readyRoom('A', 'B', 'C'), 1, SEED);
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
    const joined = joinRoom(playingRoom('A', 'B'), 'Late');
    if (joined.type !== 'seated') {
      throw new Error('expected a seat');
    }
    const message = roomStateMessage(joined.room);
    expect(message.players.map((candidate) => candidate.inRound)).toEqual([true, true, false]);
    expect(joined.room.round?.players).toHaveLength(2);
  });

  it('ignores a lock when there is no round or the seat is not in it', () => {
    const room = roomOf('A', 'B');
    expect(lockInRound(room, 1, { pieceIndex: 0, rotation: 0, row: 0, col: 0 }, () => 0)).toEqual({ type: 'ignored' });
    const playing = playingRoom('A', 'B');
    const joined = joinRoom(playing, 'Late');
    if (joined.type !== 'seated') {
      throw new Error('expected a seat');
    }
    expect(lockInRound(joined.room, joined.seat, { pieceIndex: 0, rotation: 0, row: 0, col: 0 }, () => 0)).toEqual({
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
    const joined = joinRoom(playingRoom('A', 'B'), 'Late');
    if (joined.type !== 'seated') {
      throw new Error('expected a seat');
    }
    const afterFirst = leaveRoom(joined.room, 1);
    expect(afterFirst).toMatchObject({ type: 'left', roundEnd: { winner: 2 } });
  });

  it('ends a round with no winner when the last player in it leaves', () => {
    const lone: Room = { ...roomOf('A', 'B'), round: newRound(SEED, [1]) };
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
        { ...player(1, 'A'), inRound: false },
        { ...player(2, 'B'), inRound: false },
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
