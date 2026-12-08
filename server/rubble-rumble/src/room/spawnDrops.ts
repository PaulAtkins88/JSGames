import { pieceAt } from '../../../../rubble-rumble/src/rules/bag';
import type { Board } from '../../../../rubble-rumble/src/rules/cells';
import { landingPiece, spawnPiece } from '../../../../src/shared/blocks/piece';
import type { Rotation } from '../../../../src/shared/blocks/tetrominoes';

/** A placement as a client sends it, with the rotation already known to be a real one. */
export interface SpawnDrop {
  readonly pieceIndex: number;
  readonly rotation: Rotation;
  readonly row: number;
  readonly col: number;
}

/**
 * Test support: the placement of piece `pieceIndex` when it is hard-dropped straight from its spawn
 * position. Always reachable, and stacks in the middle columns, so a board tops out in a few locks.
 * Null when the piece cannot spawn.
 */
export function dropAtSpawn(board: Board, seed: number, pieceIndex: number): SpawnDrop | null {
  const spawned = spawnPiece(board, pieceAt(seed, pieceIndex));
  if (spawned === null) {
    return null;
  }
  const { rotation, row, col } = landingPiece(board, spawned);
  return { pieceIndex, rotation, row, col };
}
