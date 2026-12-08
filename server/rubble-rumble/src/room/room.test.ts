import { describe, expect, it } from 'vitest';
import { createRoom, joinRoom, keepSeats, leaveRoom, roomStateMessage, type Room } from './room';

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

const leftOrThrow = (room: Room, seat: 1 | 2 | 3 | 4 | 5 | 6): Room => {
  const outcome = leaveRoom(room, seat);
  if (outcome.type !== 'left') {
    throw new Error('expected the room to stay open');
  }
  return outcome.room;
};

describe('createRoom', () => {
  it('seats the creator in seat 1 as host', () => {
    expect(createRoom('ABCD', 'Paul')).toEqual({ code: 'ABCD', hostSeat: 1, players: [{ seat: 1, name: 'Paul' }] });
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
        players: [
          { seat: 1, name: 'A' },
          { seat: 2, name: 'D' },
          { seat: 3, name: 'C' },
        ],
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
      players: [
        { seat: 1, name: 'A' },
        { seat: 3, name: 'C' },
      ],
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
    expect(leaveRoom(room, 5)).toEqual({ type: 'left', room });
  });
});

describe('keepSeats', () => {
  it('drops every seat not in the set, handing on the host', () => {
    expect(keepSeats(roomOf('A', 'B', 'C'), new Set([3] as const))).toEqual({
      code: 'ABCD',
      hostSeat: 3,
      players: [{ seat: 3, name: 'C' }],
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

describe('roomStateMessage', () => {
  it('describes the room', () => {
    expect(roomStateMessage(roomOf('A', 'B'))).toEqual({
      type: 'roomState',
      roomCode: 'ABCD',
      hostSeat: 1,
      players: [
        { seat: 1, name: 'A' },
        { seat: 2, name: 'B' },
      ],
    });
  });
});
