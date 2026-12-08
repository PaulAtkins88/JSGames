import { createGrid, type Grid } from '../../../src/shared/blocks/grid';
import type { TetrominoName } from '../../../src/shared/blocks/tetrominoes';

export const CHARGE_KINDS = ['rubble', 'spike', 'tilt', 'leech', 'echo', 'sweep', 'settle', 'shield'] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];

/** One solid square on a board. An empty square is null. */
export type BoardCell =
  | { readonly kind: 'tetromino'; readonly name: TetrominoName }
  | { readonly kind: 'rubble' }
  | { readonly kind: 'charge'; readonly charge: ChargeKind };

export type Board = Grid<BoardCell>;

export const BOARD_WIDTH = 10;
export const BOARD_HEIGHT = 20;

export const createBoard = (): Board => createGrid<BoardCell>(BOARD_WIDTH, BOARD_HEIGHT);
