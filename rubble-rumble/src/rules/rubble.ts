import { BOARD_HEIGHT, BOARD_WIDTH, type Board, type BoardCell } from './cells';

/** Rubble rows a line-clear attack makes for 0 to 4 lines cleared at once: a single line makes nothing. */
const ATTACK_ROWS = [0, 0, 1, 2, 3] as const;

/**
 * The most rows a player's incoming holds. Incoming lands at every lock, so it only builds up
 * between two locks, and a full board of rubble knocks anyone out: more cannot matter.
 */
export const MAX_INCOMING_ROWS = BOARD_HEIGHT;

/**
 * Rubble rows sent by clearing `linesCleared` lines with one lock. More than 4 lines (rows a Spike or
 * a Settle filled, cleared with the piece's own) send as much as 4.
 */
export const attackRows = (linesCleared: number): number =>
  ATTACK_ROWS[Math.min(linesCleared, ATTACK_ROWS.length - 1)] ?? 0;

export interface Cancelled {
  /** What is left in the attacker's own incoming. */
  readonly incoming: number;
  /** Rows that go on to the attacker's aim. */
  readonly sent: number;
}

/** A line-clear attack first cancels rows in the attacker's own incoming; only what is left is sent. */
export function cancelIncoming(attack: number, incoming: number): Cancelled {
  const cancelled = Math.min(attack, incoming);
  return { incoming: incoming - cancelled, sent: attack - cancelled };
}

/** Adds `rows` to an incoming count, up to `MAX_INCOMING_ROWS`. */
export const addIncoming = (incoming: number, rows: number): number => Math.min(MAX_INCOMING_ROWS, incoming + rows);

export interface RubbleLanding {
  readonly board: Board;
  /** A solid square was pushed off the top of the board: the player is knocked out. */
  readonly overflowed: boolean;
}

const RUBBLE: BoardCell = { kind: 'rubble' };

const rubbleRow = (gapColumn: number): (BoardCell | null)[] =>
  Array.from({ length: BOARD_WIDTH }, (_, col) => (col === gapColumn ? null : RUBBLE));

/**
 * Pushes one rubble row per gap column up from the bottom of the board: `gapColumns[0]` is the
 * highest new row and the last is the bottom row. The page and the room server both call this with
 * the server's gap columns, so their boards stay the same.
 */
export function addRubbleRows(board: Board, gapColumns: readonly number[]): RubbleLanding {
  const pushedOff = board.slice(0, gapColumns.length);
  const overflowed = pushedOff.some((row) => row.some((cell) => cell !== null));
  const added = gapColumns.map(rubbleRow);
  return { board: [...board.slice(gapColumns.length), ...added], overflowed };
}
