import { z } from 'zod';
import { TETROMINO_NAMES, type TetrominoName } from '../../../src/shared/blocks/tetrominoes';
import { BOARD_HEIGHT, BOARD_WIDTH, CHARGE_KINDS, type Board, type BoardCell, type ChargeKind } from '../rules/cells';

/**
 * A board on the wire (ADR 0003): one string per row, top row first, one character per square.
 * `.` is empty, `I` to `Z` a tetromino, `x` rubble, and `a` to `h` a charge in `CHARGE_KINDS` order.
 */
export type BoardRows = readonly string[];

const EMPTY = '.';
const RUBBLE = 'x';
const CHARGE_CODES = 'abcdefgh';

const isTetrominoName = (code: string): code is TetrominoName => TETROMINO_NAMES.some((name) => name === code);

const rowPattern = new RegExp(`^[.x${TETROMINO_NAMES.join('')}${CHARGE_CODES}]{${BOARD_WIDTH}}$`);

export const boardRowsSchema = z.array(z.string().regex(rowPattern)).length(BOARD_HEIGHT).readonly();

function codeOf(cell: BoardCell | null): string {
  if (cell === null) {
    return EMPTY;
  }
  switch (cell.kind) {
    case 'tetromino':
      return cell.name;
    case 'rubble':
      return RUBBLE;
    case 'charge':
      return CHARGE_CODES.charAt(CHARGE_KINDS.indexOf(cell.charge));
  }
}

function cellOf(code: string): BoardCell | null {
  if (code === RUBBLE) {
    return { kind: 'rubble' };
  }
  if (isTetrominoName(code)) {
    return { kind: 'tetromino', name: code };
  }
  const charge: ChargeKind | undefined = CHARGE_KINDS[CHARGE_CODES.indexOf(code)];
  return charge === undefined ? null : { kind: 'charge', charge };
}

export const encodeBoard = (board: Board): BoardRows => board.map((row) => row.map(codeOf).join(''));

/** Reads rows that passed `boardRowsSchema`. Any other character reads as an empty square. */
export const decodeBoard = (rows: BoardRows): Board => rows.map((row) => Array.from(row, cellOf));
