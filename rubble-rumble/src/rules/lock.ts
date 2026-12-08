import { clearLines, lockPiece } from '../../../src/shared/blocks/grid';
import { pieceShape, type ActivePiece } from '../../../src/shared/blocks/piece';
import type { Board } from './cells';

export interface LockResult {
  readonly board: Board;
  readonly linesCleared: number;
}

/**
 * Locks a piece into the board and clears the full rows. The page and the room server both call
 * this, so a lock changes their copies of a board the same way.
 */
export function lockAndClear(board: Board, piece: ActivePiece): LockResult {
  const locked = lockPiece(board, { kind: 'tetromino', name: piece.name }, pieceShape(piece), piece.row, piece.col);
  const { grid, linesCleared } = clearLines(locked);
  return { board: grid, linesCleared };
}
