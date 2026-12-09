import { describe, expect, it } from 'vitest';
import type { Seat } from '../../../../rubble-rumble/src/protocol/messages';
import { createBoard, type Board } from '../../../../rubble-rumble/src/rules/cells';
import type { Placement } from '../../../../rubble-rumble/src/rules/placement';
import { pieceAt } from '../../../../rubble-rumble/src/rules/bag';
import { lockAndClear } from '../../../../rubble-rumble/src/rules/lock';
import { addRubbleRows } from '../../../../rubble-rumble/src/rules/rubble';
import { landingPiece, spawnPiece } from '../../../../src/shared/blocks/piece';
import {
  isInRound,
  lockForSeat,
  newRound,
  removeFromRound,
  setAim,
  type Round,
  type RoundLockOutcome,
  type RoundPlayer,
} from './round';
import { dropAtSpawn } from '../../test/spawnDrops';

const SEED = 12345;
const NO_GAP = (): number => {
  throw new Error('no rubble should land');
};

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
    const outcome = accepted(lockForSeat(round, seat, placementFor(round, seat), NO_GAP));
    round = outcome.round;
    if (outcome.knockedOut) {
      return { round, locks };
    }
  }
  throw new Error('never knocked out');
};

describe('newRound', () => {
  it('puts every seat on an empty board with piece 0 next', () => {
    expect(newRound(SEED, [1, 3])).toEqual({
      seed: SEED,
      players: [
        { seat: 1, board: createBoard(), nextPieceIndex: 0, aim: 3, incoming: 0 },
        { seat: 3, board: createBoard(), nextPieceIndex: 0, aim: 1, incoming: 0 },
      ],
    });
  });

  it('aims each player at the seat after their own, wrapping round', () => {
    expect(newRound(SEED, [2, 4, 6]).players.map((player) => player.aim)).toEqual([4, 6, 2]);
  });
});

describe('lockForSeat', () => {
  it('accepts a good placement, locks it and moves on to the next piece', () => {
    const round = newRound(SEED, [1, 2]);
    const outcome = accepted(lockForSeat(round, 1, placementFor(round, 1), NO_GAP));
    expect(outcome).toMatchObject({ pieceIndex: 0, linesCleared: 0, knockedOut: false });
    expect(outcome.board).not.toEqual(createBoard());
    expect(outcome.round.players.find((player) => player.seat === 1)).toMatchObject({ nextPieceIndex: 1 });
    expect(outcome.round.players.find((player) => player.seat === 2)).toEqual(round.players[1]);
  });

  it('does not change the round it was given', () => {
    const round = newRound(SEED, [1, 2]);
    lockForSeat(round, 1, placementFor(round, 1), NO_GAP);
    expect(round).toEqual(newRound(SEED, [1, 2]));
  });

  it('rejects the wrong piece, giving the server next index and the unchanged board', () => {
    const round = newRound(SEED, [1, 2]);
    const placement = { ...placementFor(round, 1), pieceIndex: 5 };
    expect(lockForSeat(round, 1, placement, NO_GAP)).toEqual({
      type: 'rejected',
      reason: 'wrongPiece',
      pieceIndex: 0,
      board: createBoard(),
    });
  });

  it('rejects a placement that overlaps the stack and a floating one, with the true board', () => {
    const start = newRound(SEED, [1, 2]);
    const first = accepted(lockForSeat(start, 1, placementFor(start, 1), NO_GAP));
    const good = placementFor(first.round, 1);
    expect(lockForSeat(first.round, 1, { ...good, row: good.row + 1 }, NO_GAP)).toMatchObject({
      type: 'rejected',
      reason: 'doesNotFit',
      pieceIndex: 1,
      board: first.board,
    });
    expect(lockForSeat(first.round, 1, { ...good, row: good.row - 1 }, NO_GAP)).toMatchObject({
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
    const round: Round = { seed: SEED, players: [{ seat: 1, board: wall, nextPieceIndex: 0, aim: null, incoming: 0 }] };
    expect(lockForSeat(round, 1, onFloor, NO_GAP)).toEqual({
      type: 'rejected',
      reason: 'unreachable',
      pieceIndex: 0,
      board: wall,
    });
  });

  it('rejects a rotation that is not a turn count as not fitting', () => {
    const round = newRound(SEED, [1, 2]);
    expect(lockForSeat(round, 1, { ...placementFor(round, 1), rotation: 9 }, NO_GAP)).toMatchObject({
      type: 'rejected',
      reason: 'doesNotFit',
    });
  });

  it('says notInRound for a seat that is not in the round', () => {
    const round = newRound(SEED, [1, 2]);
    expect(lockForSeat(removeFromRound(round, 2), 2, placementFor(round, 2), NO_GAP)).toEqual({ type: 'notInRound' });
    expect(lockForSeat(round, 4, placementFor(round, 1), NO_GAP)).toEqual({ type: 'notInRound' });
  });

  it('knocks a player out once their next piece cannot spawn, and removes them from the round', () => {
    const { round, locks } = topOut(newRound(SEED, [1, 2]), 2);
    expect(locks).toBeGreaterThan(1);
    expect(isInRound(round, 2)).toBe(false);
    expect(isInRound(round, 1)).toBe(true);
  });
});

/** The first seed whose piece 0 is the given piece, so a test knows what it is dropping. */
const seedStartingWith = (name: 'I' | 'O'): number => {
  for (let seed = 1; seed < 1000; seed += 1) {
    if (pieceAt(seed, 0) === name) {
      return seed;
    }
  }
  throw new Error(`no seed starts with ${name}`);
};

const solid = { kind: 'rubble' } as const;

/** The bottom `rows` rows full except column `gap`. */
const stackWithGap = (rows: number, gap: number): Board =>
  createBoard().map((row, index) =>
    index >= createBoard().length - rows ? row.map((_, col) => (col === gap ? null : solid)) : row,
  );

/** A vertical I dropped into column `col` of `board`: the lock that fills a one-column well. */
const verticalI = (board: Board, col: number) => {
  const spawned = spawnPiece(board, 'I');
  if (spawned === null) {
    throw new Error('the I should spawn');
  }
  const landed = landingPiece(board, { ...spawned, rotation: 1, col });
  return { pieceIndex: 0, rotation: landed.rotation, row: landed.row, col: landed.col };
};

const player = (seat: Seat, extra: Partial<RoundPlayer> = {}): RoundPlayer => ({
  seat,
  board: createBoard(),
  nextPieceIndex: 0,
  aim: null,
  incoming: 0,
  ...extra,
});

const playerOf = (round: Round, seat: Seat): RoundPlayer => {
  const found = round.players.find((candidate) => candidate.seat === seat);
  if (found === undefined) {
    throw new Error(`seat ${seat} is not in the round`);
  }
  return found;
};

describe('line-clear attacks', () => {
  const seed = seedStartingWith('I');
  const well = stackWithGap(4, 0);

  it('clearing 4 lines with 1 row incoming cancels it and sends 2 rows to the aim', () => {
    const round: Round = {
      seed,
      players: [player(1, { board: well, aim: 2, incoming: 1 }), player(2, { aim: 1 })],
    };
    const gaps = [4, 6];
    const outcome = accepted(lockForSeat(round, 1, verticalI(well, 0), () => gaps.shift() ?? 0));
    expect(outcome.linesCleared).toBe(4);
    expect(outcome.effects).toEqual([]);
    expect(outcome.board).toEqual(createBoard());
    expect(playerOf(outcome.round, 1).incoming).toBe(0);
    expect(playerOf(outcome.round, 2).incoming).toBe(2);
    expect(playerOf(outcome.round, 2).board).toEqual(createBoard());
    expect(gaps).toEqual([4, 6]);
  });

  it('lands the target rubble at their own next lock, with the drawn gap columns', () => {
    const attacked: Round = {
      seed,
      players: [player(1, { board: well, aim: 2 }), player(2, { aim: 1 })],
    };
    const afterAttack = accepted(lockForSeat(attacked, 1, verticalI(well, 0), NO_GAP)).round;
    expect(playerOf(afterAttack, 2)).toMatchObject({ incoming: 3, board: createBoard() });

    const drawn = [13, 27, 40];
    const placement = dropAtSpawn(createBoard(), seed, 0);
    if (placement === null) {
      throw new Error('piece 0 should spawn');
    }
    const landing = accepted(lockForSeat(afterAttack, 2, placement, () => (drawn.shift() ?? 0) % 10));
    const own = lockAndClear(createBoard(), { name: pieceAt(seed, 0), ...placement });
    expect(landing.effects).toEqual([{ kind: 'rubbleRows', gapColumns: [3, 7, 0] }]);
    expect(landing.board).toEqual(addRubbleRows(own.board, [3, 7, 0]).board);
    expect(playerOf(landing.round, 2).incoming).toBe(0);
    expect(landing.knockedOut).toBe(false);
  });

  it('does not touch the attacker board, and sends nothing when the clear is a single line', () => {
    const single: Board = stackWithGap(1, 0);
    const round: Round = { seed, players: [player(1, { board: single, aim: 2 }), player(2, { aim: 1 })] };
    const outcome = accepted(lockForSeat(round, 1, verticalI(single, 0), NO_GAP));
    expect(outcome.linesCleared).toBe(1);
    expect(playerOf(outcome.round, 2).incoming).toBe(0);
  });

  it('sends nothing when the player has no aim', () => {
    const round: Round = { seed, players: [player(1, { board: well, aim: null })] };
    const outcome = accepted(lockForSeat(round, 1, verticalI(well, 0), NO_GAP));
    expect(outcome.linesCleared).toBe(4);
    expect(outcome.round.players).toHaveLength(1);
  });

  it('knocks the player out when the rubble pushes a solid square off the top', () => {
    const topped: Board = createBoard().map((row, index) => (index === 0 ? [solid, ...row.slice(1)] : row));
    const round: Round = {
      seed,
      players: [player(1, { board: topped, incoming: 1, aim: 2 }), player(2, { aim: 1, incoming: 0 })],
    };
    const outcome = accepted(lockForSeat(round, 1, placementFor(round, 1), () => 5));
    expect(outcome.effects).toEqual([{ kind: 'rubbleRows', gapColumns: [5] }]);
    expect(outcome.knockedOut).toBe(true);
    expect(isInRound(outcome.round, 1)).toBe(false);
  });

  it('moves the aim on when the aimed player is knocked out', () => {
    const topped: Board = createBoard().map((row, index) => (index === 0 ? [solid, ...row.slice(1)] : row));
    const round: Round = {
      seed,
      players: [player(1, { aim: 2 }), player(2, { board: topped, incoming: 1, aim: 3 }), player(3, { aim: 1 })],
    };
    const outcome = accepted(lockForSeat(round, 2, placementFor(round, 2), () => 5));
    expect(outcome.knockedOut).toBe(true);
    expect(playerOf(outcome.round, 1).aim).toBe(3);
    expect(playerOf(outcome.round, 3).aim).toBe(1);
  });
});

describe('removeFromRound', () => {
  it('moves the aim on for everyone who aimed at the player, and leaves other aims alone', () => {
    const round = newRound(SEED, [1, 2, 3, 4]);
    const next = removeFromRound(round, 2);
    expect(next.players.map((candidate) => [candidate.seat, candidate.aim])).toEqual([
      [1, 3],
      [3, 4],
      [4, 1],
    ]);
  });

  it('leaves the last player with no aim', () => {
    expect(removeFromRound(newRound(SEED, [1, 2]), 2).players).toEqual([
      expect.objectContaining({ seat: 1, aim: null }),
    ]);
  });
});

describe('setAim', () => {
  const round = newRound(SEED, [1, 2, 4]);

  it('aims at another player in the round', () => {
    expect(playerOf(setAim(round, 1, 4), 1).aim).toBe(4);
  });

  it.each([
    ['self', 1, 1],
    ['a seat that is out of the round', 1, 3],
    ['a seat that is not in the round when the sender is not either', 5, 1],
    ['the seat already aimed at', 1, 2],
  ] as const)('returns the same round for %s', (_, seat, target) => {
    expect(setAim(round, seat, target)).toBe(round);
  });
});
