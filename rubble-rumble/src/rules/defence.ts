import { BOARD_WIDTH, type Board, type BoardCell } from './cells';
import type { LandingCharge } from './charges';

/** How many rows a Sweep clears from the bottom of the stack. */
export const SWEEP_ROWS = 2;

const emptyRow = (): (BoardCell | null)[] => Array.from({ length: BOARD_WIDTH }, () => null);

/**
 * A Sweep: the bottom `SWEEP_ROWS` rows go (charges in them are lost, not banked), everything above
 * drops that far, and the same number of empty rows open at the top. These are not lines cleared.
 */
export const sweepRows = (board: Board): Board => [
  ...Array.from({ length: Math.min(SWEEP_ROWS, board.length) }, emptyRow),
  ...board.slice(0, Math.max(0, board.length - SWEEP_ROWS)),
];

/**
 * A Settle: in every column the solid squares (blocks, rubble and charges alike) fall straight down
 * to the floor, keeping their order. A row this fills stays until the player's next lock clears it.
 */
export function settleStack(board: Board): Board {
  const settled = board.map(() => emptyRow());
  for (let col = 0; col < BOARD_WIDTH; col += 1) {
    let floor = board.length - 1;
    for (let row = board.length - 1; row >= 0; row -= 1) {
      const cell = board[row]?.[col] ?? null;
      const target = settled[floor];
      if (cell !== null && target !== undefined) {
        target[col] = cell;
        floor -= 1;
      }
    }
  }
  return settled;
}

/** What a Shield leaves of the waiting landing charges: the player's own Sweep and Settle, in order. */
export const shieldIncoming = (charges: readonly LandingCharge[]): readonly LandingCharge[] =>
  charges.filter((charge) => charge === 'sweep' || charge === 'settle');
