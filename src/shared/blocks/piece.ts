import { canMoveTo, gridWidth, type Grid } from './grid';
import { shapeAt, turn, type Rotation, type RotationDirection, type Shape, type TetrominoName } from './tetrominoes';

/** The falling tetromino. (row, col) is the top-left of `shapeAt(name, rotation)`. */
export interface ActivePiece {
  readonly name: TetrominoName;
  readonly rotation: Rotation;
  readonly row: number;
  readonly col: number;
}

export type MoveDirection = 'left' | 'right' | 'down';

const STEPS: Readonly<Record<MoveDirection, { readonly row: number; readonly col: number }>> = {
  left: { row: 0, col: -1 },
  right: { row: 0, col: 1 },
  down: { row: 1, col: 0 },
};

export const pieceShape = (piece: ActivePiece): Shape => shapeAt(piece.name, piece.rotation);

const fits = <C>(grid: Grid<C>, piece: ActivePiece): boolean =>
  canMoveTo(grid, piece.row, piece.col, pieceShape(piece));

/** Spawns at the top, centred (rounded left). Null if it does not fit: the player is knocked out. */
export function spawnPiece<C>(grid: Grid<C>, name: TetrominoName): ActivePiece | null {
  const shapeWidth = shapeAt(name, 0)[0]?.length ?? 0;
  const piece: ActivePiece = { name, rotation: 0, row: 0, col: Math.floor((gridWidth(grid) - shapeWidth) / 2) };
  return fits(grid, piece) ? piece : null;
}

/** One step left, right or down. Null when blocked. */
export function movePiece<C>(grid: Grid<C>, piece: ActivePiece, direction: MoveDirection): ActivePiece | null {
  const step = STEPS[direction];
  const moved: ActivePiece = { ...piece, row: piece.row + step.row, col: piece.col + step.col };
  return fits(grid, moved) ? moved : null;
}

/**
 * A quarter turn in place: the top-left stays put and there are no wall kicks. Null when the
 * turned shape does not fit. The server's reachability search uses exactly this rule.
 */
export function rotatePiece<C>(grid: Grid<C>, piece: ActivePiece, direction: RotationDirection): ActivePiece | null {
  const turned: ActivePiece = { ...piece, rotation: turn(piece.rotation, direction) };
  return fits(grid, turned) ? turned : null;
}

/** True if the piece cannot move down. */
export const isResting = <C>(grid: Grid<C>, piece: ActivePiece): boolean => movePiece(grid, piece, 'down') === null;

/** The piece moved straight down as far as it goes: both the hard-drop target and the ghost position. */
export function landingPiece<C>(grid: Grid<C>, piece: ActivePiece): ActivePiece {
  let landed = piece;
  for (let next = movePiece(grid, landed, 'down'); next !== null; next = movePiece(grid, landed, 'down')) {
    landed = next;
  }
  return landed;
}
