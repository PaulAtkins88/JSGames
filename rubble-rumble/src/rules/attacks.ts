import type { Board, BoardCell } from './cells';
import type { RubbleLanding } from './rubble';

/** How many rubble squares a Spike stacks up. */
export const SPIKE_HEIGHT = 3;

/** Which way a Tilt shifts a stack: -1 is one column left, 1 one column right. */
export type TiltDirection = -1 | 1;

const RUBBLE: BoardCell = { kind: 'rubble' };

/**
 * A Spike: `SPIKE_HEIGHT` rubble squares stacked on the highest solid square of `column` (on the
 * floor when the column is empty). Squares that do not fit above the top of the board overflow, and
 * a board that overflows knocks the player out, as rubble rows do. A row the spike fills stays on
 * the board until the player's next lock clears it.
 */
export function addSpike(board: Board, column: number): RubbleLanding {
  const top = board.findIndex((cells) => cells[column] != null);
  const floor = top === -1 ? board.length : top;
  const spikeRows = new Set(Array.from({ length: SPIKE_HEIGHT }, (_, step) => floor - 1 - step));
  return {
    board: board.map((cells, row) =>
      spikeRows.has(row) ? cells.map((cell, col) => (col === column ? RUBBLE : cell)) : cells,
    ),
    overflowed: floor < SPIKE_HEIGHT,
  };
}

/**
 * A Tilt: every row of the stack shifts one column in `direction`. The square pushed off one side
 * comes back in on the other, so each row keeps its blocks and its gaps, and no row fills up.
 */
export const tiltStack = (board: Board, direction: TiltDirection): Board =>
  board.map((cells) =>
    direction === 1 ? [...cells.slice(-1), ...cells.slice(0, -1)] : [...cells.slice(1), ...cells.slice(0, 1)],
  );
