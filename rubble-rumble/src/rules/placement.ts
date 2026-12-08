import { canMoveTo, type Grid } from '../../../src/shared/blocks/grid';
import {
  isResting,
  movePiece,
  pieceShape,
  rotatePiece,
  spawnPiece,
  type ActivePiece,
  type MoveDirection,
} from '../../../src/shared/blocks/piece';
import type { Rotation, RotationDirection } from '../../../src/shared/blocks/tetrominoes';
import { pieceAt } from './bag';
import type { Board } from './cells';

/** The lock message a browser sends (ADR 0003). */
export interface Placement {
  readonly pieceIndex: number;
  readonly rotation: Rotation;
  readonly row: number;
  readonly col: number;
}

export type PlacementRejection = 'wrongPiece' | 'doesNotFit' | 'notResting' | 'unreachable';

export type PlacementResult =
  { readonly ok: true; readonly piece: ActivePiece } | { readonly ok: false; readonly reason: PlacementRejection };

const MOVES: readonly MoveDirection[] = ['left', 'right', 'down'];
const TURNS: readonly RotationDirection[] = ['clockwise', 'anticlockwise'];

const keyOf = ({ rotation, row, col }: ActivePiece): string => `${rotation},${row},${col}`;

/**
 * Breadth-first search from the spawn point using only the moves a player has: left, right,
 * down, and in-place turns. At most 4 x height x width states.
 */
export function isReachable<C>(grid: Grid<C>, target: ActivePiece): boolean {
  const start = spawnPiece(grid, target.name);
  if (start === null) {
    return false;
  }
  const targetKey = keyOf(target);
  const seen = new Set<string>([keyOf(start)]);
  const queue: ActivePiece[] = [start];
  for (const current of queue) {
    if (keyOf(current) === targetKey) {
      return true;
    }
    const neighbours = [
      ...MOVES.map((direction) => movePiece(grid, current, direction)),
      ...TURNS.map((direction) => rotatePiece(grid, current, direction)),
    ];
    for (const next of neighbours) {
      if (next !== null && !seen.has(keyOf(next))) {
        seen.add(keyOf(next));
        queue.push(next);
      }
    }
  }
  return false;
}

/** The server's check on every lock. It does not lock; the caller does that with `lockPiece`. */
export function checkPlacement(
  board: Board,
  seed: number,
  nextPieceIndex: number,
  placement: Placement,
): PlacementResult {
  if (placement.pieceIndex !== nextPieceIndex) {
    return { ok: false, reason: 'wrongPiece' };
  }
  const piece: ActivePiece = {
    name: pieceAt(seed, nextPieceIndex),
    rotation: placement.rotation,
    row: placement.row,
    col: placement.col,
  };
  if (!canMoveTo(board, piece.row, piece.col, pieceShape(piece))) {
    return { ok: false, reason: 'doesNotFit' };
  }
  if (!isResting(board, piece)) {
    return { ok: false, reason: 'notResting' };
  }
  if (!isReachable(board, piece)) {
    return { ok: false, reason: 'unreachable' };
  }
  return { ok: true, piece };
}
