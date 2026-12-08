import { describe, expect, it } from 'vitest';
import type { Seat } from '../../../../rubble-rumble/src/protocol/messages';
import { createBoard } from '../../../../rubble-rumble/src/rules/cells';
import type { Placement } from '../../../../rubble-rumble/src/rules/placement';
import { isInRound, lockInRound, removeFromRound, startRound, type Round, type RoundLockOutcome } from './round';
import { dropAtSpawn } from './spawnDrops';

const SEED = 12345;

const placementFor = (round: Round, seat: Seat): Placement => {
  const player = round.players.find((candidate) => candidate.seat === seat);
  const placement = player && dropAtSpawn(player.board, round.seed, player.nextPieceIndex);
  if (!placement) {
    throw new Error(`seat ${seat} has no placement`);
  }
  return placement;
};

const accepted = (outcome: RoundLockOutcome) => {
  if (outcome.type !== 'accepted') {
    throw new Error(`expected accepted, got ${outcome.type}`);
  }
  return outcome;
};

/** Hard-drops seat's pieces at spawn until they are knocked out; returns the round and how many locks it took. */
const topOut = (start: Round, seat: Seat): { round: Round; locks: number } => {
  let round = start;
  for (let locks = 1; locks < 100; locks += 1) {
    const outcome = accepted(lockInRound(round, seat, placementFor(round, seat)));
    round = outcome.round;
    if (outcome.knockedOut) {
      return { round, locks };
    }
  }
  throw new Error('never knocked out');
};

describe('startRound', () => {
  it('puts every seat on an empty board with piece 0 next', () => {
    expect(startRound(SEED, [1, 3])).toEqual({
      seed: SEED,
      players: [
        { seat: 1, board: createBoard(), nextPieceIndex: 0 },
        { seat: 3, board: createBoard(), nextPieceIndex: 0 },
      ],
    });
  });
});

describe('lockInRound', () => {
  it('accepts a good placement, locks it and moves on to the next piece', () => {
    const round = startRound(SEED, [1, 2]);
    const outcome = accepted(lockInRound(round, 1, placementFor(round, 1)));
    expect(outcome).toMatchObject({ pieceIndex: 0, linesCleared: 0, knockedOut: false });
    expect(outcome.board).not.toEqual(createBoard());
    expect(outcome.round.players.find((player) => player.seat === 1)).toMatchObject({ nextPieceIndex: 1 });
    expect(outcome.round.players.find((player) => player.seat === 2)).toEqual(round.players[1]);
  });

  it('does not change the round it was given', () => {
    const round = startRound(SEED, [1, 2]);
    lockInRound(round, 1, placementFor(round, 1));
    expect(round).toEqual(startRound(SEED, [1, 2]));
  });

  it('rejects the wrong piece, giving the server next index and the unchanged board', () => {
    const round = startRound(SEED, [1, 2]);
    const placement = { ...placementFor(round, 1), pieceIndex: 5 };
    expect(lockInRound(round, 1, placement)).toEqual({
      type: 'rejected',
      reason: 'wrongPiece',
      pieceIndex: 0,
      board: createBoard(),
    });
  });

  it('rejects a placement that overlaps the stack and a floating one, with the true board', () => {
    const start = startRound(SEED, [1, 2]);
    const first = accepted(lockInRound(start, 1, placementFor(start, 1)));
    const good = placementFor(first.round, 1);
    expect(lockInRound(first.round, 1, { ...good, row: good.row + 1 })).toMatchObject({
      type: 'rejected',
      reason: 'doesNotFit',
      pieceIndex: 1,
      board: first.board,
    });
    expect(lockInRound(first.round, 1, { ...good, row: good.row - 1 })).toMatchObject({
      type: 'rejected',
      reason: 'notResting',
      pieceIndex: 1,
      board: first.board,
    });
  });

  it('rejects a placement the player could not reach from the spawn point', () => {
    const empty = createBoard();
    const wall = empty.map((row, index) => (index === 10 ? row.map(() => ({ kind: 'rubble' as const })) : row));
    const onFloor = dropAtSpawn(empty, SEED, 0);
    if (onFloor === null) {
      throw new Error('piece 0 should spawn on an empty board');
    }
    const round: Round = { seed: SEED, players: [{ seat: 1, board: wall, nextPieceIndex: 0 }] };
    expect(lockInRound(round, 1, onFloor)).toEqual({
      type: 'rejected',
      reason: 'unreachable',
      pieceIndex: 0,
      board: wall,
    });
  });

  it('rejects a rotation that is not a turn count as not fitting', () => {
    const round = startRound(SEED, [1, 2]);
    expect(lockInRound(round, 1, { ...placementFor(round, 1), rotation: 9 })).toMatchObject({
      type: 'rejected',
      reason: 'doesNotFit',
    });
  });

  it('says notInRound for a seat that is not in the round', () => {
    const round = startRound(SEED, [1, 2]);
    expect(lockInRound(removeFromRound(round, 2), 2, placementFor(round, 2))).toEqual({ type: 'notInRound' });
    expect(lockInRound(round, 4, placementFor(round, 1))).toEqual({ type: 'notInRound' });
  });

  it('knocks a player out once their next piece cannot spawn, and removes them from the round', () => {
    const { round, locks } = topOut(startRound(SEED, [1, 2]), 2);
    expect(locks).toBeGreaterThan(1);
    expect(isInRound(round, 2)).toBe(false);
    expect(isInRound(round, 1)).toBe(true);
  });
});
