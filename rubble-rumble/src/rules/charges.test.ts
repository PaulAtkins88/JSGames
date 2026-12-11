import { describe, expect, it } from 'vitest';
import { BOARD_HEIGHT, CHARGE_KINDS, createBoard, type Board, type BoardCell, type ChargeKind } from './cells';
import {
  BANK_SIZE,
  EARNABLE_CHARGES,
  FIRED_AT,
  LANDING_CHARGES,
  LINES_PER_CHARGE,
  MAX_CHARGES_PER_LOCK,
  addToBank,
  chargeableSquares,
  chargesEarned,
  chargesInFullRows,
  cycleBank,
  drawChargePlacements,
  placeCharges,
  worksWhenFired,
} from './charges';

const rubble: BoardCell = { kind: 'rubble' };
const block: BoardCell = { kind: 'tetromino', name: 'T' };

/** A board with the given squares solid. */
const boardWith = (squares: readonly (readonly [number, number, BoardCell?])[]): Board => {
  const rows = createBoard().map((cells) => [...cells]);
  for (const [row, col, cell] of squares) {
    const cells = rows[row];
    if (cells !== undefined) {
      cells[col] = cell ?? rubble;
    }
  }
  return rows;
};

const charge = (kind: ChargeKind): BoardCell => ({ kind: 'charge', charge: kind });

describe('the charge kinds', () => {
  it('works only the way FIRED_AT says, for every charge', () => {
    for (const kind of CHARGE_KINDS) {
      const right = FIRED_AT[kind];
      const wrong = right === 'aim' ? 'self' : 'aim';
      expect(worksWhenFired(kind, right)).toBe(true);
      expect(worksWhenFired(kind, wrong)).toBe(false);
    }
  });

  it('fires the attack charges and Leech at the aim, and the rest on yourself', () => {
    expect(CHARGE_KINDS.filter((kind) => FIRED_AT[kind] === 'aim')).toEqual(['rubble', 'spike', 'tilt', 'leech']);
    expect(CHARGE_KINDS.filter((kind) => FIRED_AT[kind] === 'self')).toEqual(['echo', 'sweep', 'settle', 'shield']);
  });

  it('lands Spike, Tilt, Sweep and Settle after the next lock', () => {
    expect(LANDING_CHARGES).toEqual(['spike', 'tilt', 'sweep', 'settle']);
  });

  it('earns all eight charges', () => {
    expect([...EARNABLE_CHARGES].sort()).toEqual([...CHARGE_KINDS].sort());
    expect(EARNABLE_CHARGES).toHaveLength(8);
  });
});

describe('addToBank', () => {
  it('adds to the back', () => {
    expect(addToBank(['rubble'], ['spike', 'tilt'])).toEqual(['rubble', 'spike', 'tilt']);
  });

  it('keeps the first five and loses the rest', () => {
    const full: ChargeKind[] = ['rubble', 'rubble', 'rubble', 'rubble', 'spike'];
    expect(addToBank(full, ['tilt'])).toEqual(full);
    expect(addToBank(['rubble', 'spike', 'tilt', 'rubble'], ['spike', 'tilt'])).toEqual([
      'rubble',
      'spike',
      'tilt',
      'rubble',
      'spike',
    ]);
    expect(
      addToBank(
        [],
        Array.from({ length: BANK_SIZE + 1 }, () => 'tilt' as const),
      ),
    ).toHaveLength(BANK_SIZE);
  });

  it('does not change the bank it was given', () => {
    const bank: readonly ChargeKind[] = ['rubble'];
    addToBank(bank, ['spike']);
    expect(bank).toEqual(['rubble']);
  });
});

describe('cycleBank', () => {
  it('moves the front charge to the back', () => {
    expect(cycleBank(['rubble', 'spike', 'tilt'])).toEqual(['spike', 'tilt', 'rubble']);
    expect(cycleBank(['rubble', 'spike'])).toEqual(['spike', 'rubble']);
  });

  it('leaves an empty bank and a bank of one as they are', () => {
    const empty: readonly ChargeKind[] = [];
    const one: readonly ChargeKind[] = ['tilt'];
    expect(cycleBank(empty)).toBe(empty);
    expect(cycleBank(one)).toBe(one);
  });
});

describe('chargesEarned', () => {
  it('carries a single line over to the next lock', () => {
    expect(chargesEarned(0, 1)).toEqual({ charges: 0, towardNext: 1 });
    expect(chargesEarned(1, 1)).toEqual({ charges: 1, towardNext: 0 });
  });

  it('earns one charge for every two lines, keeping the odd line', () => {
    expect(chargesEarned(0, 2)).toEqual({ charges: 1, towardNext: 0 });
    expect(chargesEarned(1, 4)).toEqual({ charges: 2, towardNext: 1 });
    expect(chargesEarned(0, 4)).toEqual({ charges: 2, towardNext: 0 });
  });

  it('earns nothing for no lines', () => {
    expect(chargesEarned(1, 0)).toEqual({ charges: 0, towardNext: 1 });
  });

  it('never earns more than MAX_CHARGES_PER_LOCK in one lock', () => {
    expect(chargesEarned(LINES_PER_CHARGE - 1, BOARD_HEIGHT).charges).toBe(MAX_CHARGES_PER_LOCK);
  });
});

describe('chargeableSquares', () => {
  it('lists solid squares without a charge, top to bottom and left to right', () => {
    const board = boardWith([
      [19, 3],
      [18, 5, block],
      [18, 1, charge('spike')],
      [19, 0],
    ]);
    expect(chargeableSquares(board)).toEqual([
      { row: 18, col: 5 },
      { row: 19, col: 0 },
      { row: 19, col: 3 },
    ]);
  });

  it('is empty for an empty stack', () => {
    expect(chargeableSquares(createBoard())).toEqual([]);
  });
});

describe('drawChargePlacements', () => {
  const board = boardWith([
    [19, 0],
    [19, 1],
    [19, 2],
  ]);

  it('draws each square then each kind, and takes the square out of the pool', () => {
    // Square draw 1 picks col 1; the pool is now cols 0 and 2, so a draw of 1 picks col 2.
    const draws = [1, 2, 1, 0];
    const placed = drawChargePlacements(board, 2, () => draws.shift() ?? 0);
    expect(placed).toEqual([
      { row: 19, col: 1, charge: EARNABLE_CHARGES[2] },
      { row: 19, col: 2, charge: EARNABLE_CHARGES[0] },
    ]);
  });

  it('draws within the right bounds', () => {
    const bounds: number[] = [];
    drawChargePlacements(board, 1, (bound) => {
      bounds.push(bound);
      return 0;
    });
    expect(bounds).toEqual([3, EARNABLE_CHARGES.length]);
  });

  it('never reuses a square, and stops when the stack runs out of squares', () => {
    const placed = drawChargePlacements(board, 5, () => 0);
    expect(placed).toHaveLength(3);
    expect(new Set(placed.map(({ row, col }) => `${row},${col}`)).size).toBe(3);
  });

  it('never picks a square that already holds a charge', () => {
    const marked = boardWith([
      [19, 0, charge('tilt')],
      [19, 1],
    ]);
    expect(drawChargePlacements(marked, 2, () => 0)).toEqual([{ row: 19, col: 1, charge: EARNABLE_CHARGES[0] }]);
  });

  it('places nothing on an empty stack or for a count of 0, and draws nothing', () => {
    const never = (): number => {
      throw new Error('no draw expected');
    };
    expect(drawChargePlacements(createBoard(), 2, never)).toEqual([]);
    expect(drawChargePlacements(board, 0, never)).toEqual([]);
  });
});

describe('placeCharges', () => {
  it('puts each charge on its block', () => {
    const board = boardWith([[19, 0]]);
    const placed = placeCharges(board, [{ row: 19, col: 0, charge: 'spike' }]);
    expect(placed[19]?.[0]).toEqual(charge('spike'));
    expect(board[19]?.[0]).toEqual(rubble);
  });

  it('leaves an empty square and a square off the board alone', () => {
    const board = boardWith([[19, 0]]);
    expect(
      placeCharges(board, [
        { row: 19, col: 5, charge: 'tilt' },
        { row: 25, col: 0, charge: 'tilt' },
        { row: 0, col: 12, charge: 'tilt' },
      ]),
    ).toEqual(board);
  });
});

describe('chargesInFullRows', () => {
  const fullRow = (row: number, charges: Readonly<Record<number, ChargeKind>> = {}): [number, number, BoardCell][] =>
    Array.from({ length: 10 }, (_, col): [number, number, BoardCell] => [
      row,
      col,
      charges[col] === undefined ? rubble : charge(charges[col]),
    ]);

  it('reads the charges of full rows top to bottom and left to right', () => {
    const board = boardWith([...fullRow(18, { 7: 'tilt', 2: 'rubble' }), ...fullRow(19, { 0: 'spike' })]);
    expect(chargesInFullRows(board)).toEqual(['rubble', 'tilt', 'spike']);
  });

  it('ignores rows that are not full', () => {
    const almost = fullRow(19, { 0: 'spike' }).slice(0, 9);
    expect(chargesInFullRows(boardWith(almost))).toEqual([]);
    expect(chargesInFullRows(createBoard())).toEqual([]);
  });
});
