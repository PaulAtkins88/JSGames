import { BOARD_HEIGHT, CHARGE_KINDS, type Board, type BoardCell, type ChargeKind } from './cells';

/** The attack charges: fired at the aim, they wait in the target's incoming (`landOn` in the room server). */
export const ATTACK_CHARGES = ['rubble', 'spike', 'tilt'] as const;
export type AttackCharge = (typeof ATTACK_CHARGES)[number];

/**
 * Where each charge works: fired at the aim, or on yourself. Fired the other way it does nothing and
 * stays in the bank. Every kind in `CHARGE_KINDS` must have an entry here.
 */
export const FIRED_AT = {
  rubble: 'aim',
  spike: 'aim',
  tilt: 'aim',
  leech: 'aim',
  echo: 'self',
  sweep: 'self',
  settle: 'self',
  shield: 'self',
} as const satisfies Readonly<Record<ChargeKind, 'aim' | 'self'>>;

/**
 * Charges that wait in a player's incoming as their own effect and land after that player's next
 * lock, in the order they were fired: Spike and Tilt fired at them, and their own Sweep and Settle.
 * A Rubble charge waits as one incoming row.
 */
export const LANDING_CHARGES = ['spike', 'tilt', 'sweep', 'settle'] as const;
export type LandingCharge = (typeof LANDING_CHARGES)[number];

/** The kinds the room server puts on a stack: all eight, each as likely as the others. */
export const EARNABLE_CHARGES: readonly ChargeKind[] = CHARGE_KINDS;

/** A bank holds 5 charges; one more is lost. */
export const BANK_SIZE = 5;

/** Lines a player clears for each charge put on their stack: one number, to tune after playtests. */
export const LINES_PER_CHARGE = 2;

/**
 * The most landing charges (Spike, Tilt, Sweep and Settle) a player's incoming holds; more are lost,
 * the player's own Sweep and Settle included. Incoming lands at every lock, so it only builds up
 * between two locks.
 */
export const MAX_INCOMING_CHARGES = 10;

/**
 * The most lines one lock can clear. A piece fills at most 4 rows, but rows filled by a Spike or a
 * Settle also clear at the next lock, so the only sure bound is the board's height.
 */
const MOST_LINES_AT_ONCE = BOARD_HEIGHT;

/** The most charges one lock puts on a stack: the most lines at once, with one line already carried over. */
export const MAX_CHARGES_PER_LOCK = Math.floor((LINES_PER_CHARGE - 1 + MOST_LINES_AT_ONCE) / LINES_PER_CHARGE);

/** Whether firing `charge` this way does anything (`FIRED_AT`). */
export const worksWhenFired = (charge: ChargeKind, at: 'aim' | 'self'): boolean => FIRED_AT[charge] === at;

/** Adds charges to the back of a bank, keeping the first `BANK_SIZE`: the rest are lost. */
export const addToBank = (bank: readonly ChargeKind[], charges: readonly ChargeKind[]): readonly ChargeKind[] =>
  [...bank, ...charges].slice(0, BANK_SIZE);

/** Moves the front charge to the back. An empty bank, or one charge, stays as it is. */
export const cycleBank = (bank: readonly ChargeKind[]): readonly ChargeKind[] =>
  bank.length < 2 ? bank : [...bank.slice(1), ...bank.slice(0, 1)];

export interface Earned {
  /** Charges to put on the stack now. */
  readonly charges: number;
  /** Lines cleared towards the next charge. */
  readonly towardNext: number;
}

/** Every `LINES_PER_CHARGE` lines cleared earns a charge; the rest carry over to the next lock. */
export function chargesEarned(towardNext: number, linesCleared: number): Earned {
  const lines = towardNext + linesCleared;
  return { charges: Math.floor(lines / LINES_PER_CHARGE), towardNext: lines % LINES_PER_CHARGE };
}

/** A square on a board, top row 0. */
export interface Square {
  readonly row: number;
  readonly col: number;
}

/** One charge put on one block of a stack. */
export interface PlacedCharge extends Square {
  readonly charge: ChargeKind;
}

/** The solid squares that do not hold a charge yet, top to bottom and left to right: where a new charge may go. */
export function chargeableSquares(board: Board): readonly Square[] {
  const squares: Square[] = [];
  for (const [row, cells] of board.entries()) {
    for (const [col, cell] of cells.entries()) {
      if (cell !== null && cell.kind !== 'charge') {
        squares.push({ row, col });
      }
    }
  }
  return squares;
}

/**
 * Picks up to `count` different squares for new charges, each square and kind drawn with
 * `drawBelow` (a whole number from 0 up to, but not including, its argument). An empty stack gets none.
 */
export function drawChargePlacements(
  board: Board,
  count: number,
  drawBelow: (bound: number) => number,
): readonly PlacedCharge[] {
  const free = [...chargeableSquares(board)];
  const placed: PlacedCharge[] = [];
  while (placed.length < count && free.length > 0) {
    const [square] = free.splice(drawBelow(free.length), 1);
    const charge = EARNABLE_CHARGES[drawBelow(EARNABLE_CHARGES.length)];
    if (square === undefined || charge === undefined) {
      break;
    }
    placed.push({ ...square, charge });
  }
  return placed;
}

/** Puts each charge on its block. A square that is empty or off the board is left as it is. */
export function placeCharges(board: Board, placed: readonly PlacedCharge[]): Board {
  const rows = board.map((cells) => [...cells]);
  for (const { row, col, charge } of placed) {
    const cells = rows[row];
    // Off the board reads as undefined, an empty square as null: both are left alone.
    if (cells?.[col] != null) {
      const cell: BoardCell = { kind: 'charge', charge };
      cells[col] = cell;
    }
  }
  return rows;
}

/** The charges in the full rows of a board, top to bottom and left to right: what a line clear banks. */
export const chargesInFullRows = (board: Board): readonly ChargeKind[] =>
  board
    .filter((cells) => cells.every((cell) => cell !== null))
    .flatMap((cells) => cells.flatMap((cell) => (cell?.kind === 'charge' ? [cell.charge] : [])));
