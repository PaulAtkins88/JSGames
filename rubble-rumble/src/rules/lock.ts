import { clearLines, lockPiece } from '../../../src/shared/blocks/grid';
import { pieceShape, type ActivePiece } from '../../../src/shared/blocks/piece';
import type { Board, ChargeKind } from './cells';
import { chargesInFullRows } from './charges';

export interface LockResult {
  readonly board: Board;
  readonly linesCleared: number;
  /** The charges in the cleared rows, top to bottom and left to right: they go to the player's bank. */
  readonly banked: readonly ChargeKind[];
}

/**
 * Locks a piece into the board and clears the full rows. The page and the room server both call
 * this, so a lock changes their copies of a board the same way.
 */
export function lockAndClear(board: Board, piece: ActivePiece): LockResult {
  const locked = lockPiece(board, { kind: 'tetromino', name: piece.name }, pieceShape(piece), piece.row, piece.col);
  const { grid, linesCleared } = clearLines(locked);
  return { board: grid, linesCleared, banked: chargesInFullRows(locked) };
}
