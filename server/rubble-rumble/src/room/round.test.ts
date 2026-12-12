import { describe, expect, it } from 'vitest';
import type { Seat } from '../../../../rubble-rumble/src/protocol/messages';
import {
  BOARD_HEIGHT,
  CHARGE_KINDS,
  createBoard,
  type Board,
  type BoardCell,
  type ChargeKind,
} from '../../../../rubble-rumble/src/rules/cells';
import type { Placement } from '../../../../rubble-rumble/src/rules/placement';
import { pieceAt } from '../../../../rubble-rumble/src/rules/bag';
import { lockAndClear } from '../../../../rubble-rumble/src/rules/lock';
import { settleStack, sweepRows } from '../../../../rubble-rumble/src/rules/defence';
import { addRubbleRows } from '../../../../rubble-rumble/src/rules/rubble';
import { landingPiece, spawnPiece } from '../../../../src/shared/blocks/piece';
import { applyEffects } from '../../../../rubble-rumble/src/rules/effects';
import { FIRED_AT, MAX_INCOMING_CHARGES } from '../../../../rubble-rumble/src/rules/charges';
import {
  cycleBankInRound,
  fireCharge,
  isInRound,
  leechFindsNothing,
  lockDeadline,
  lockForSeat,
  LOCK_GRACE_MS,
  MIN_PIECE_MS,
  newRound,
  placeForSeat,
  forcedPlacement,
  respawn,
  removeFromRound,
  setAim,
  type Round,
  type RoundLockOutcome,
  type RoundPlayer,
} from './round';
import { dropAtSpawn } from '../../test/spawnDrops';
import { EARNABLE_CHARGES } from '../../../../rubble-rumble/src/rules/charges';

const SEED = 12345;
const NO_GAP = (): number => {
  throw new Error('no rubble should land');
};

/** Places a piece with no clock: the time floor and the countdown are `lockForSeat`'s, tested on their own. */
const place = (round: Round, seat: Seat, placement: Placement, drawBelow: (bound: number) => number) =>
  placeForSeat(round, seat, placement, drawBelow, 0);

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
    const outcome = accepted(place(round, seat, placementFor(round, seat), NO_GAP));
    round = outcome.round;
    if (outcome.knockedOut) {
      return { round, locks };
    }
  }
  throw new Error('never knocked out');
};

const player = (seat: Seat, extra: Partial<RoundPlayer> = {}): RoundPlayer => ({
  seat,
  board: createBoard(),
  nextPieceIndex: 0,
  aim: null,
  incoming: 0,
  incomingCharges: [],
  bank: [],
  linesTowardCharge: 0,
  echo: false,
  linesCleared: 0,
  spawnedAt: 0,
  ...extra,
});

const playerOf = (round: Round, seat: Seat): RoundPlayer => {
  const found = round.players.find((candidate) => candidate.seat === seat);
  if (found === undefined) {
    throw new Error(`seat ${seat} is not in the round`);
  }
  return found;
};

describe('newRound', () => {
  it('puts every seat on an empty board with piece 0 next', () => {
    expect(newRound(SEED, [1, 3], 0)).toEqual({
      seed: SEED,
      startsAt: 0,
      players: [
        { ...player(1), aim: 3 },
        { ...player(3), aim: 1 },
      ],
    });
  });

  it('aims each player at the seat after their own, wrapping round', () => {
    expect(newRound(SEED, [2, 4, 6], 0).players.map((player) => player.aim)).toEqual([4, 6, 2]);
  });
});

describe('placeForSeat', () => {
  it('accepts a good placement, locks it and moves on to the next piece', () => {
    const round = newRound(SEED, [1, 2], 0);
    const outcome = accepted(place(round, 1, placementFor(round, 1), NO_GAP));
    expect(outcome).toMatchObject({ pieceIndex: 0, linesCleared: 0, knockedOut: false });
    expect(outcome.board).not.toEqual(createBoard());
    expect(outcome.round.players.find((player) => player.seat === 1)).toMatchObject({ nextPieceIndex: 1 });
    expect(outcome.round.players.find((player) => player.seat === 2)).toEqual(round.players[1]);
  });

  it('does not change the round it was given', () => {
    const round = newRound(SEED, [1, 2], 0);
    place(round, 1, placementFor(round, 1), NO_GAP);
    expect(round).toEqual(newRound(SEED, [1, 2], 0));
  });

  it('rejects the wrong piece, giving the server next index and the unchanged board', () => {
    const round = newRound(SEED, [1, 2], 0);
    const placement = { ...placementFor(round, 1), pieceIndex: 5 };
    expect(place(round, 1, placement, NO_GAP)).toEqual({
      type: 'rejected',
      reason: 'wrongPiece',
      pieceIndex: 0,
      board: createBoard(),
    });
  });

  it('rejects a placement that overlaps the stack and a floating one, with the true board', () => {
    const start = newRound(SEED, [1, 2], 0);
    const first = accepted(place(start, 1, placementFor(start, 1), NO_GAP));
    const good = placementFor(first.round, 1);
    expect(place(first.round, 1, { ...good, row: good.row + 1 }, NO_GAP)).toMatchObject({
      type: 'rejected',
      reason: 'doesNotFit',
      pieceIndex: 1,
      board: first.board,
    });
    expect(place(first.round, 1, { ...good, row: good.row - 1 }, NO_GAP)).toMatchObject({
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
    const round: Round = { seed: SEED, startsAt: 0, players: [player(1, { board: wall })] };
    expect(place(round, 1, onFloor, NO_GAP)).toEqual({
      type: 'rejected',
      reason: 'unreachable',
      pieceIndex: 0,
      board: wall,
    });
  });

  it('rejects a rotation that is not a turn count as not fitting', () => {
    const round = newRound(SEED, [1, 2], 0);
    expect(place(round, 1, { ...placementFor(round, 1), rotation: 9 }, NO_GAP)).toMatchObject({
      type: 'rejected',
      reason: 'doesNotFit',
    });
  });

  it('says notInRound for a seat that is not in the round', () => {
    const round = newRound(SEED, [1, 2], 0);
    expect(place(removeFromRound(round, 2), 2, placementFor(round, 2), NO_GAP)).toEqual({ type: 'notInRound' });
    expect(place(round, 4, placementFor(round, 1), NO_GAP)).toEqual({ type: 'notInRound' });
  });

  it('knocks a player out once their next piece cannot spawn, and removes them from the round', () => {
    const { round, locks } = topOut(newRound(SEED, [1, 2], 0), 2);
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

describe('line-clear attacks', () => {
  const seed = seedStartingWith('I');
  const well = stackWithGap(4, 0);

  it('clearing 4 lines with 1 row incoming cancels it and sends 2 rows to the aim', () => {
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { board: well, aim: 2, incoming: 1 }), player(2, { aim: 1 })],
    };
    const gaps = [4, 6];
    const outcome = accepted(place(round, 1, verticalI(well, 0), () => gaps.shift() ?? 0));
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
      startsAt: 0,
      players: [player(1, { board: well, aim: 2 }), player(2, { aim: 1 })],
    };
    const afterAttack = accepted(place(attacked, 1, verticalI(well, 0), NO_GAP)).round;
    expect(playerOf(afterAttack, 2)).toMatchObject({ incoming: 3, board: createBoard() });

    const drawn = [13, 27, 40];
    const placement = dropAtSpawn(createBoard(), seed, 0);
    if (placement === null) {
      throw new Error('piece 0 should spawn');
    }
    const landing = accepted(place(afterAttack, 2, placement, () => (drawn.shift() ?? 0) % 10));
    const own = lockAndClear(createBoard(), { name: pieceAt(seed, 0), ...placement });
    expect(landing.effects).toEqual([{ kind: 'rubbleRows', gapColumns: [3, 7, 0] }]);
    expect(landing.board).toEqual(addRubbleRows(own.board, [3, 7, 0]).board);
    expect(playerOf(landing.round, 2).incoming).toBe(0);
    expect(landing.knockedOut).toBe(false);
  });

  it('does not touch the attacker board, and sends nothing when the clear is a single line', () => {
    const single: Board = stackWithGap(1, 0);
    const round: Round = { seed, startsAt: 0, players: [player(1, { board: single, aim: 2 }), player(2, { aim: 1 })] };
    const outcome = accepted(place(round, 1, verticalI(single, 0), NO_GAP));
    expect(outcome.linesCleared).toBe(1);
    expect(playerOf(outcome.round, 2).incoming).toBe(0);
  });

  it('sends nothing when the player has no aim', () => {
    const round: Round = { seed, startsAt: 0, players: [player(1, { board: well, aim: null })] };
    const outcome = accepted(place(round, 1, verticalI(well, 0), NO_GAP));
    expect(outcome.linesCleared).toBe(4);
    expect(outcome.round.players).toHaveLength(1);
  });

  it('knocks the player out when the rubble pushes a solid square off the top', () => {
    const topped: Board = createBoard().map((row, index) => (index === 0 ? [solid, ...row.slice(1)] : row));
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { board: topped, incoming: 1, aim: 2 }), player(2, { aim: 1, incoming: 0 })],
    };
    const outcome = accepted(place(round, 1, placementFor(round, 1), () => 5));
    expect(outcome.effects).toEqual([{ kind: 'rubbleRows', gapColumns: [5] }]);
    expect(outcome.knockedOut).toBe(true);
    expect(isInRound(outcome.round, 1)).toBe(false);
  });

  it('moves the aim on when the aimed player is knocked out', () => {
    const topped: Board = createBoard().map((row, index) => (index === 0 ? [solid, ...row.slice(1)] : row));
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2 }), player(2, { board: topped, incoming: 1, aim: 3 }), player(3, { aim: 1 })],
    };
    const outcome = accepted(place(round, 2, placementFor(round, 2), () => 5));
    expect(outcome.knockedOut).toBe(true);
    expect(playerOf(outcome.round, 1).aim).toBe(3);
    expect(playerOf(outcome.round, 3).aim).toBe(1);
  });
});

/** Draws from a queue of numbers, whatever the bound (the code under test reduces them itself). */
const drawing = (values: number[]) => (): number => values.shift() ?? 0;

const chargeCell = (charge: ChargeKind): BoardCell => ({ kind: 'charge', charge });

describe('earning charges', () => {
  const seed = seedStartingWith('I');

  it('puts a charge on the stack for every two lines, as a chargesPlaced effect', () => {
    // Five rows with a well: the I clears four and leaves one row of nine blocks.
    const board = stackWithGap(5, 0);
    const round: Round = { seed, startsAt: 0, players: [player(1, { board, aim: 2 }), player(2, { aim: 1 })] };
    const outcome = accepted(place(round, 1, verticalI(board, 0), drawing([0, 1, 0, 2])));
    expect(outcome.effects).toEqual([
      {
        kind: 'chargesPlaced',
        charges: [
          { row: 19, col: 1, charge: EARNABLE_CHARGES[1] },
          { row: 19, col: 2, charge: EARNABLE_CHARGES[2] },
        ],
      },
    ]);
    expect(outcome.board[19]?.[1]).toEqual(chargeCell(EARNABLE_CHARGES[1] ?? 'rubble'));
    expect(outcome.board[19]?.[2]).toEqual(chargeCell(EARNABLE_CHARGES[2] ?? 'rubble'));
    expect(playerOf(outcome.round, 1)).toMatchObject({ linesTowardCharge: 0, bank: [] });
  });

  it('carries a single line over to the next lock, then earns a charge', () => {
    const board = stackWithGap(1, 0);
    const round: Round = { seed, startsAt: 0, players: [player(1, { board, aim: 2 }), player(2, { aim: 1 })] };
    const first = accepted(place(round, 1, verticalI(board, 0), NO_GAP));
    expect(first.effects).toEqual([]);
    expect(playerOf(first.round, 1).linesTowardCharge).toBe(1);

    // Next lock, with one line already carried: one charge on the three I squares left in column 1.
    const next = stackWithGap(1, 1).map((row, index) => (index < 19 ? row.map(() => null) : row));
    const carried: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { board: next, aim: 2, linesTowardCharge: 1 }), player(2, { aim: 1 })],
    };
    const second = accepted(place(carried, 1, verticalI(next, 1), drawing([0, 2])));
    expect(second.effects).toEqual([
      { kind: 'chargesPlaced', charges: [{ row: 17, col: 1, charge: EARNABLE_CHARGES[2] }] },
    ]);
    expect(playerOf(second.round, 1).linesTowardCharge).toBe(0);
  });

  it('keeps the odd line when four lines meet a carry of one: two charges, one carried', () => {
    const board = stackWithGap(5, 0);
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { board, aim: 2, linesTowardCharge: 1 }), player(2, { aim: 1 })],
    };
    const outcome = accepted(place(round, 1, verticalI(board, 0), drawing([0, 0, 0, 0])));
    expect(outcome.effects).toHaveLength(1);
    expect(playerOf(outcome.round, 1).linesTowardCharge).toBe(1);
  });

  it('puts no charge on an empty stack, and the lines still count', () => {
    const board = stackWithGap(4, 0);
    const round: Round = { seed, startsAt: 0, players: [player(1, { board, aim: 2 }), player(2, { aim: 1 })] };
    const outcome = accepted(place(round, 1, verticalI(board, 0), NO_GAP));
    expect(outcome.effects).toEqual([]);
    expect(playerOf(outcome.round, 1).linesTowardCharge).toBe(0);
  });
});

describe('banking charges', () => {
  const seed = seedStartingWith('I');
  const charged = (): Board =>
    stackWithGap(4, 0).map((row, index) => {
      const cells = [...row];
      if (index === 18) {
        cells[5] = chargeCell('spike');
      }
      if (index === 19) {
        cells[2] = chargeCell('tilt');
      }
      return cells;
    });

  it('banks the charges in the rows a lock clears, top to bottom', () => {
    const board = charged();
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { board, aim: 2, bank: ['rubble'] }), player(2, { aim: 1 })],
    };
    const outcome = accepted(place(round, 1, verticalI(board, 0), NO_GAP));
    expect(playerOf(outcome.round, 1).bank).toEqual(['rubble', 'spike', 'tilt']);
  });

  it('loses the charges that do not fit in a bank of five', () => {
    const board = charged();
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { board, aim: 2, bank: ['rubble', 'rubble', 'rubble', 'rubble'] }), player(2, { aim: 1 })],
    };
    const outcome = accepted(place(round, 1, verticalI(board, 0), NO_GAP));
    expect(playerOf(outcome.round, 1).bank).toEqual(['rubble', 'rubble', 'rubble', 'rubble', 'spike']);
  });

  it('leaves the bank alone when no row clears', () => {
    const round = newRound(seed, [1, 2], 0);
    const outcome = accepted(place(round, 1, placementFor(round, 1), NO_GAP));
    expect(playerOf(outcome.round, 1).bank).toEqual([]);
  });
});

describe('landing attack charges', () => {
  const seed = seedStartingWith('I');

  it('draws gap columns below 10 and tilt directions below 2', () => {
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2 }), player(2, { aim: 1, incoming: 2, incomingCharges: ['spike', 'tilt'] })],
    };
    const bounds: number[] = [];
    accepted(
      place(round, 2, placementFor(round, 2), (bound) => {
        bounds.push(bound);
        return 0;
      }),
    );
    expect(bounds).toEqual([10, 10, 10, 2]);
  });

  it('maps the draws onto the effects and applies them with applyEffects', () => {
    const own = lockAndClear(createBoard(), {
      name: pieceAt(seed, 0),
      ...(dropAtSpawn(createBoard(), seed, 0) ?? { rotation: 0, row: 0, col: 0 }),
    });
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2 }), player(2, { aim: 1, incoming: 1, incomingCharges: ['tilt', 'spike', 'tilt'] })],
    };
    const draws = [4, 0, 7, 1];
    const outcome = accepted(place(round, 2, placementFor(round, 2), () => draws.shift() ?? 0));
    expect(outcome.effects).toEqual([
      { kind: 'rubbleRows', gapColumns: [4] },
      { kind: 'tilt', direction: -1 },
      { kind: 'spike', column: 7 },
      { kind: 'tilt', direction: 1 },
    ]);
    expect(outcome.board).toEqual(applyEffects(own.board, outcome.effects).board);
    expect(playerOf(outcome.round, 2)).toMatchObject({ incoming: 0, incomingCharges: [] });
  });

  it('places charges first, then lands rubble, then the Spike', () => {
    const board = stackWithGap(1, 0);
    const round: Round = {
      seed,
      startsAt: 0,
      players: [
        player(1, { aim: 2 }),
        player(2, { board, aim: 1, incoming: 2, incomingCharges: ['spike'], linesTowardCharge: 1 }),
      ],
    };
    const draws = [0, 2, 3, 4, 6];
    const outcome = accepted(place(round, 2, verticalI(board, 0), () => draws.shift() ?? 0));
    expect(outcome.effects).toEqual([
      { kind: 'chargesPlaced', charges: [{ row: 17, col: 0, charge: EARNABLE_CHARGES[2] }] },
      { kind: 'rubbleRows', gapColumns: [3, 4] },
      { kind: 'spike', column: 6 },
    ]);
    expect(outcome.knockedOut).toBe(false);
  });

  it('knocks the player out when a Spike overflows, and applies nothing after it', () => {
    const topped: Board = createBoard().map((row, index) => (index === 1 ? [solid, ...row.slice(1)] : row));
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2 }), player(2, { board: topped, aim: 1, incomingCharges: ['spike', 'tilt'] })],
    };
    const draws = [0, 1];
    const outcome = accepted(place(round, 2, placementFor(round, 2), () => draws.shift() ?? 0));
    expect(outcome.knockedOut).toBe(true);
    expect(outcome.effects).toEqual([
      { kind: 'spike', column: 0 },
      { kind: 'tilt', direction: 1 },
    ]);
    expect(isInRound(outcome.round, 2)).toBe(false);
    expect(outcome.board[0]?.[9]).toBeNull();
  });
});

describe('fireCharge', () => {
  const duel = (bank: readonly ChargeKind[], target: Partial<RoundPlayer> = {}): Round => ({
    seed: SEED,
    startsAt: 0,
    players: [player(1, { aim: 2, bank }), player(2, { aim: 1, ...target })],
  });

  it('sends a Rubble charge to the aim as one incoming row, and spends it', () => {
    const next = fireCharge(duel(['rubble', 'spike']), 1, 'aim');
    expect(playerOf(next, 1).bank).toEqual(['spike']);
    expect(playerOf(next, 2)).toMatchObject({ incoming: 1, incomingCharges: [] });
  });

  it('adds a Rubble charge to rows already waiting', () => {
    expect(playerOf(fireCharge(duel(['rubble'], { incoming: 2 }), 1, 'aim'), 2).incoming).toBe(3);
  });

  it.each(['spike', 'tilt'] as const)('queues a %s charge on the aim, behind those already waiting', (kind) => {
    const next = fireCharge(duel([kind], { incomingCharges: ['tilt'] }), 1, 'aim');
    expect(playerOf(next, 1).bank).toEqual([]);
    expect(playerOf(next, 2)).toMatchObject({ incoming: 0, incomingCharges: ['tilt', kind] });
  });

  it('keeps fired charges in the order they were fired', () => {
    const first = fireCharge(duel(['spike', 'tilt']), 1, 'aim');
    expect(playerOf(fireCharge(first, 1, 'aim'), 2).incomingCharges).toEqual(['spike', 'tilt']);
  });

  it('loses a Spike or Tilt past the cap of waiting charges, but the charge still leaves the bank', () => {
    const full = Array.from({ length: MAX_INCOMING_CHARGES }, () => 'spike' as const);
    const next = fireCharge(duel(['tilt'], { incomingCharges: full }), 1, 'aim');
    expect(playerOf(next, 2).incomingCharges).toEqual(full);
    expect(playerOf(next, 1).bank).toEqual([]);
  });

  it('does not touch anyone else or the boards, and does not change the round it was given', () => {
    const round = newRound(SEED, [1, 2, 3], 0);
    const armed: Round = {
      ...round,
      players: round.players.map((p) => (p.seat === 1 ? { ...p, bank: ['rubble'] } : p)),
    };
    const next = fireCharge(armed, 1, 'aim');
    expect(playerOf(next, 3)).toBe(playerOf(armed, 3));
    expect(playerOf(next, 2).board).toBe(playerOf(armed, 2).board);
    expect(playerOf(armed, 1).bank).toEqual(['rubble']);
  });

  it.each(CHARGE_KINDS)('keeps a %s charge in the bank when fired the wrong way, and changes nothing', (kind) => {
    const wrong = FIRED_AT[kind] === 'aim' ? 'self' : 'aim';
    const round = duel([kind], { bank: ['spike'] });
    expect(fireCharge(round, 1, wrong)).toBe(round);
  });

  it('changes nothing for an empty bank, a charge with nothing to hit, or a seat that is out', () => {
    const empty = duel([]);
    expect(fireCharge(empty, 1, 'aim')).toBe(empty);
    const noAim: Round = { seed: SEED, startsAt: 0, players: [player(1, { aim: null, bank: ['rubble'] })] };
    expect(fireCharge(noAim, 1, 'aim')).toBe(noAim);
    const armed = duel(['rubble']);
    expect(fireCharge(armed, 5, 'aim')).toBe(armed);
    expect(fireCharge(removeFromRound(armed, 2), 2, 'aim')).toEqual(removeFromRound(armed, 2));
  });

  it('does not change the target board; the charge lands at their next lock, not before', () => {
    const seed = seedStartingWith('I');
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2, bank: ['spike'] }), player(2, { aim: 1 })],
    };
    const fired = fireCharge(round, 1, 'aim');
    expect(playerOf(fired, 2).board).toBe(playerOf(round, 2).board);
    // The firer locking does not land it either.
    const firerLock = accepted(place(fired, 1, placementFor(fired, 1), NO_GAP));
    expect(playerOf(firerLock.round, 2)).toMatchObject({ incomingCharges: ['spike'], board: createBoard() });
    // The target's own lock lands it.
    const landed = accepted(place(firerLock.round, 2, placementFor(firerLock.round, 2), drawing([3])));
    expect(landed.effects).toEqual([{ kind: 'spike', column: 3 }]);
    expect(playerOf(landed.round, 2).incomingCharges).toEqual([]);
  });
});

describe('fireCharge: tactic and defence charges', () => {
  const duel = (
    bank: readonly ChargeKind[],
    own: Partial<RoundPlayer> = {},
    target: Partial<RoundPlayer> = {},
  ): Round => ({
    seed: SEED,
    startsAt: 0,
    players: [player(1, { aim: 2, bank, ...own }), player(2, { aim: 1, ...target })],
  });

  describe('Leech', () => {
    it('moves the front charge of the aim bank to the back of the firer bank', () => {
      const next = fireCharge(duel(['leech', 'rubble'], {}, { bank: ['shield', 'tilt'] }), 1, 'aim');
      expect(playerOf(next, 1).bank).toEqual(['rubble', 'shield']);
      expect(playerOf(next, 2).bank).toEqual(['tilt']);
    });

    it('stays in the bank, with nothing changing, when the aim bank is empty', () => {
      const round = duel(['leech', 'rubble']);
      expect(fireCharge(round, 1, 'aim')).toBe(round);
    });

    it('has room for the stolen charge when the firer bank was full', () => {
      const next = fireCharge(
        duel(['leech', 'rubble', 'rubble', 'rubble', 'rubble'], {}, { bank: ['echo'] }),
        1,
        'aim',
      );
      expect(playerOf(next, 1).bank).toEqual(['rubble', 'rubble', 'rubble', 'rubble', 'echo']);
    });

    it('stays in the bank when there is no aim', () => {
      const round: Round = { seed: SEED, startsAt: 0, players: [player(1, { aim: null, bank: ['leech'] })] };
      expect(fireCharge(round, 1, 'aim')).toBe(round);
    });
  });

  describe('Echo', () => {
    it('makes Echo ready and leaves the bank', () => {
      const next = fireCharge(duel(['echo', 'tilt']), 1, 'self');
      expect(playerOf(next, 1)).toMatchObject({ echo: true, bank: ['tilt'] });
    });

    it('is used up without stacking when one is already ready', () => {
      const next = fireCharge(duel(['echo'], { echo: true }), 1, 'self');
      expect(playerOf(next, 1)).toMatchObject({ echo: true, bank: [] });
    });
  });

  describe('Sweep and Settle', () => {
    it.each(['sweep', 'settle'] as const)('queues a %s on the firer own incoming, behind those waiting', (kind) => {
      const next = fireCharge(duel([kind], { incomingCharges: ['spike'] }), 1, 'self');
      expect(playerOf(next, 1)).toMatchObject({ bank: [], incomingCharges: ['spike', kind] });
      expect(playerOf(next, 2).incomingCharges).toEqual([]);
    });

    it('keeps the order they were fired in', () => {
      const first = fireCharge(duel(['sweep', 'settle']), 1, 'self');
      expect(playerOf(fireCharge(first, 1, 'self'), 1).incomingCharges).toEqual(['sweep', 'settle']);
    });

    it('shares the cap with Spike and Tilt, and is lost past it while still leaving the bank', () => {
      const full = Array.from({ length: MAX_INCOMING_CHARGES }, () => 'spike' as const);
      const next = fireCharge(duel(['sweep'], { incomingCharges: full }), 1, 'self');
      expect(playerOf(next, 1)).toMatchObject({ bank: [], incomingCharges: full });
    });

    it('does not change the board until the next lock', () => {
      const round = duel(['sweep']);
      expect(playerOf(fireCharge(round, 1, 'self'), 1).board).toBe(playerOf(round, 1).board);
    });
  });

  describe('Shield', () => {
    it('clears incoming rows and waiting Spikes and Tilts, and keeps own Sweeps and Settles in order', () => {
      const next = fireCharge(
        duel(['shield', 'rubble'], { incoming: 3, incomingCharges: ['spike', 'sweep', 'tilt', 'settle', 'sweep'] }),
        1,
        'self',
      );
      expect(playerOf(next, 1)).toMatchObject({
        bank: ['rubble'],
        incoming: 0,
        incomingCharges: ['sweep', 'settle', 'sweep'],
      });
    });

    it('is used up when nothing is waiting', () => {
      const next = fireCharge(duel(['shield']), 1, 'self');
      expect(playerOf(next, 1)).toMatchObject({ bank: [], incoming: 0, incomingCharges: [] });
    });
  });
});

describe('leechFindsNothing', () => {
  const duel = (bank: readonly ChargeKind[], targetBank: readonly ChargeKind[]): Round => ({
    seed: SEED,
    startsAt: 0,
    players: [player(1, { aim: 2, bank }), player(2, { aim: 1, bank: targetBank })],
  });

  it('is true for a front Leech fired at an aim whose bank is empty', () => {
    expect(leechFindsNothing(duel(['leech', 'tilt'], []), 1, 'aim')).toBe(true);
  });

  it('is false when the aim has a charge, the Leech is not in front, or it is fired on yourself', () => {
    expect(leechFindsNothing(duel(['leech'], ['tilt']), 1, 'aim')).toBe(false);
    expect(leechFindsNothing(duel(['rubble', 'leech'], []), 1, 'aim')).toBe(false);
    expect(leechFindsNothing(duel(['leech'], []), 1, 'self')).toBe(false);
  });

  it('is false for an empty bank, a seat that is out, or no aim', () => {
    expect(leechFindsNothing(duel([], []), 1, 'aim')).toBe(false);
    expect(leechFindsNothing(duel(['leech'], []), 5, 'aim')).toBe(false);
    const noAim: Round = { seed: SEED, startsAt: 0, players: [player(1, { aim: null, bank: ['leech'] })] };
    expect(leechFindsNothing(noAim, 1, 'aim')).toBe(false);
  });
});

describe('Echo at a lock', () => {
  const seed = seedStartingWith('I');
  const duel = (board: Board, own: Partial<RoundPlayer>): Round => ({
    seed,
    startsAt: 0,
    players: [player(1, { board, aim: 2, ...own }), player(2, { aim: 1 })],
  });

  it('doubles a 4-line attack before it cancels incoming: 6, cancel 1, send 5', () => {
    const well = stackWithGap(4, 0);
    const outcome = accepted(place(duel(well, { echo: true, incoming: 1 }), 1, verticalI(well, 0), (): number => 0));
    expect(outcome.linesCleared).toBe(4);
    expect(playerOf(outcome.round, 1)).toMatchObject({ incoming: 0, echo: false });
    expect(playerOf(outcome.round, 2).incoming).toBe(5);
  });

  it('uses Echo up when the whole doubled attack cancels: 2 lines, 2 incoming, send 0', () => {
    const well = stackWithGap(2, 0);
    const outcome = accepted(place(duel(well, { echo: true, incoming: 2 }), 1, verticalI(well, 0), (): number => 0));
    expect(outcome.linesCleared).toBe(2);
    expect(playerOf(outcome.round, 1)).toMatchObject({ incoming: 0, echo: false });
    expect(playerOf(outcome.round, 2).incoming).toBe(0);
  });

  it('doubles a 2-line attack with nothing to cancel', () => {
    const well = stackWithGap(2, 0);
    const outcome = accepted(place(duel(well, { echo: true }), 1, verticalI(well, 0), (): number => 0));
    expect(playerOf(outcome.round, 2).incoming).toBe(2);
    expect(playerOf(outcome.round, 1).echo).toBe(false);
  });

  it('stays ready after a 1-line clear, which makes no attack', () => {
    const well = stackWithGap(1, 0);
    const outcome = accepted(place(duel(well, { echo: true }), 1, verticalI(well, 0), (): number => 0));
    expect(outcome.linesCleared).toBe(1);
    expect(playerOf(outcome.round, 1).echo).toBe(true);
    expect(playerOf(outcome.round, 2).incoming).toBe(0);
  });

  it('stays ready after a lock that clears nothing', () => {
    const round = duel(createBoard(), { echo: true });
    expect(playerOf(accepted(place(round, 1, placementFor(round, 1), (): number => 0)).round, 1).echo).toBe(true);
  });

  it('sends the plain attack when Echo is not ready', () => {
    const well = stackWithGap(4, 0);
    const outcome = accepted(place(duel(well, {}), 1, verticalI(well, 0), (): number => 0));
    expect(playerOf(outcome.round, 2).incoming).toBe(3);
  });

  it('starts every round with Echo not ready', () => {
    expect(newRound(SEED, [1, 2], 0).players.every((p) => !p.echo)).toBe(true);
  });
});

describe('landing Sweep and Settle', () => {
  const seed = seedStartingWith('I');

  it('lands own Sweeps and Settles first, then the rows, then Spikes and Tilts, each in fired order', () => {
    const round: Round = {
      seed,
      startsAt: 0,
      players: [
        player(1, { aim: 2 }),
        player(2, { aim: 1, incoming: 1, incomingCharges: ['settle', 'spike', 'sweep'] }),
      ],
    };
    const draws = [4, 7];
    const outcome = accepted(place(round, 2, placementFor(round, 2), () => draws.shift() ?? 0));
    expect(outcome.effects).toEqual([
      { kind: 'settle' },
      { kind: 'sweep' },
      { kind: 'rubbleRows', gapColumns: [4] },
      { kind: 'spike', column: 7 },
    ]);
    expect(playerOf(outcome.round, 2).incomingCharges).toEqual([]);
  });

  it('makes room with a Sweep before the rows land, so it can save a tall stack', () => {
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2 }), player(2, { aim: 1, incoming: 2, incomingCharges: ['sweep'] })],
    };
    const { effects } = accepted(place(round, 2, placementFor(round, 2), (): number => 0));
    const tall = stackWithGap(BOARD_HEIGHT - 1, 0);
    expect(applyEffects(tall, effects).overflowed).toBe(false);
    expect(applyEffects(tall, [...effects].reverse()).overflowed).toBe(true);
  });

  it('sweeps the board the lock leaves, and does not count it as a line clear', () => {
    const own = lockAndClear(createBoard(), {
      name: pieceAt(seed, 0),
      ...(dropAtSpawn(createBoard(), seed, 0) ?? { rotation: 0, row: 0, col: 0 }),
    });
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2 }), player(2, { aim: 1, incomingCharges: ['sweep'] })],
    };
    const outcome = accepted(place(round, 2, placementFor(round, 2), NO_GAP));
    expect(outcome.effects).toEqual([{ kind: 'sweep' }]);
    expect(outcome.board).toEqual(sweepRows(own.board));
    expect(outcome.linesCleared).toBe(0);
    expect(playerOf(outcome.round, 2)).toMatchObject({ bank: [], linesTowardCharge: 0 });
  });

  it('settles the board the lock leaves, with the rows a Spike left floating', () => {
    const own = lockAndClear(createBoard(), {
      name: pieceAt(seed, 0),
      ...(dropAtSpawn(createBoard(), seed, 0) ?? { rotation: 0, row: 0, col: 0 }),
    });
    const round: Round = {
      seed,
      startsAt: 0,
      players: [player(1, { aim: 2 }), player(2, { aim: 1, incomingCharges: ['settle'] })],
    };
    const outcome = accepted(place(round, 2, placementFor(round, 2), NO_GAP));
    expect(outcome.board).toEqual(settleStack(own.board));
    expect(outcome.board).toEqual(applyEffects(own.board, outcome.effects).board);
  });
});

describe('cycleBankInRound', () => {
  const armed = (bank: readonly ChargeKind[]): Round => ({ seed: SEED, startsAt: 0, players: [player(1, { bank })] });

  it('moves the front charge to the back', () => {
    expect(playerOf(cycleBankInRound(armed(['rubble', 'spike', 'tilt']), 1), 1).bank).toEqual([
      'spike',
      'tilt',
      'rubble',
    ]);
  });

  it('returns the same round for an empty bank, a bank of one, or a seat that is out', () => {
    for (const round of [armed([]), armed(['tilt'])]) {
      expect(cycleBankInRound(round, 1)).toBe(round);
    }
    const round = armed(['rubble', 'spike']);
    expect(cycleBankInRound(round, 3)).toBe(round);
  });
});

describe('removeFromRound', () => {
  it('moves the aim on for everyone who aimed at the player, and leaves other aims alone', () => {
    const round = newRound(SEED, [1, 2, 3, 4], 0);
    const next = removeFromRound(round, 2);
    expect(next.players.map((candidate) => [candidate.seat, candidate.aim])).toEqual([
      [1, 3],
      [3, 4],
      [4, 1],
    ]);
  });

  it('leaves the last player with no aim', () => {
    expect(removeFromRound(newRound(SEED, [1, 2], 0), 2).players).toEqual([
      expect.objectContaining({ seat: 1, aim: null }),
    ]);
  });
});

describe('setAim', () => {
  const round = newRound(SEED, [1, 2, 4], 0);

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

describe('lockForSeat', () => {
  const START = 50_000;

  it('refuses a lock during the countdown as tooSoon, with the server board and piece', () => {
    const round = newRound(SEED, [1, 2], START);
    expect(lockForSeat(round, 1, placementFor(round, 1), NO_GAP, START - 1)).toEqual({
      type: 'rejected',
      reason: 'tooSoon',
      pieceIndex: 0,
      board: createBoard(),
    });
  });

  it('refuses a lock within the time floor of its spawn, and takes one at the floor', () => {
    const round = newRound(SEED, [1, 2], START);
    expect(lockForSeat(round, 1, placementFor(round, 1), NO_GAP, START + MIN_PIECE_MS - 1)).toMatchObject({
      type: 'rejected',
      reason: 'tooSoon',
    });
    const first = accepted(lockForSeat(round, 1, placementFor(round, 1), NO_GAP, START + MIN_PIECE_MS));
    // The next piece spawned when the lock was taken: its floor runs from there.
    const second = placementFor(first.round, 1);
    const at = START + 2 * MIN_PIECE_MS;
    expect(lockForSeat(first.round, 1, second, NO_GAP, at - 1)).toMatchObject({ type: 'rejected', reason: 'tooSoon' });
    expect(lockForSeat(first.round, 1, second, NO_GAP, at)).toMatchObject({ type: 'accepted', pieceIndex: 1 });
  });

  it('says notInRound before anything about time', () => {
    expect(lockForSeat(newRound(SEED, [1, 2], START), 3, placementFor(newRound(SEED, [1], 0), 1), NO_GAP, 0)).toEqual({
      type: 'notInRound',
    });
  });
});

describe('lock deadlines', () => {
  it('runs a whole fall at the gravity for the lines cleared, plus the grace, from the spawn', () => {
    expect(lockDeadline(player(1, { spawnedAt: 10_000 }))).toBe(10_000 + 22 * 1000 + LOCK_GRACE_MS);
    expect(lockDeadline(player(1, { spawnedAt: 10_000, linesCleared: 10 }))).toBe(10_000 + 22 * 800 + LOCK_GRACE_MS);
    expect(lockDeadline(player(1, { spawnedAt: 0, linesCleared: 500 }))).toBe(22 * 100 + LOCK_GRACE_MS);
  });

  it('counts the lines each lock clears, as the page does, and spawns the next piece at the lock', () => {
    const solid = { kind: 'rubble' } as const;
    const seed = seedStartingWith('I');
    const well = createBoard().map((row, index) =>
      index >= 16 ? row.map((_, col) => (col === 0 ? null : solid)) : row,
    );
    const round: Round = { seed, startsAt: 0, players: [player(1, { board: well, aim: null, linesCleared: 3 })] };
    const outcome = accepted(placeForSeat(round, 1, verticalI(well, 0), NO_GAP, 7777));
    expect(playerOf(outcome.round, 1)).toMatchObject({ linesCleared: 7, spawnedAt: 7777 });
  });

  it('respawns a piece at the later of now and the end of the countdown', () => {
    const round = newRound(SEED, [1, 2], 5000);
    expect(playerOf(respawn(round, 1, 9000), 1).spawnedAt).toBe(9000);
    expect(playerOf(respawn(round, 2, 1000), 2).spawnedAt).toBe(5000);
    expect(playerOf(respawn(round, 1, 9000), 2).spawnedAt).toBe(5000);
  });
});

describe('forcedPlacement', () => {
  it('hard-drops the next piece from where it spawns, and places it', () => {
    const round = newRound(SEED, [1, 2], 0);
    const placement = forcedPlacement(round, 1);
    expect(placement).toEqual(dropAtSpawn(createBoard(), SEED, 0));
    expect(placement && place(round, 1, placement, NO_GAP)).toMatchObject({ type: 'accepted', pieceIndex: 0 });
  });

  it('is null for a seat not in the round', () => {
    expect(forcedPlacement(newRound(SEED, [1, 2], 0), 3)).toBeNull();
  });
});
