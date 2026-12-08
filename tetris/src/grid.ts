import type { Shape, TetrominoName } from './tetrominoes';

export const GRID_WIDTH = 10;
export const GRID_HEIGHT = 20;

/** An empty square is null; a locked square remembers which tetromino filled it. */
export type Cell = TetrominoName | null;
export type Grid = readonly (readonly Cell[])[];

export interface ClearResult {
  readonly grid: Grid;
  readonly linesCleared: number;
}

const createEmptyRow = (): Cell[] => Array<Cell>(GRID_WIDTH).fill(null);

export function createGrid(): Grid {
  return Array.from({ length: GRID_HEIGHT }, createEmptyRow);
}

/** True if the shape, with its top-left corner at (row, col), is inside the grid and overlaps nothing. */
export function canMoveTo(grid: Grid, row: number, col: number, shape: Shape): boolean {
  for (const [r, shapeRow] of shape.entries()) {
    for (const [c, filled] of shapeRow.entries()) {
      if (filled === 0) {
        continue;
      }
      const y = row + r;
      const x = col + c;
      if (y < 0 || y >= GRID_HEIGHT || x < 0 || x >= GRID_WIDTH) {
        return false;
      }
      // Anything other than an explicit empty (null) square blocks the move.
      if (grid[y]?.[x] !== null) {
        return false;
      }
    }
  }
  return true;
}

/** Returns a new grid with the shape written into it at (row, col). */
export function lockPiece(grid: Grid, name: TetrominoName, shape: Shape, row: number, col: number): Grid {
  return grid.map((cells, r) => cells.map((cell, c) => (shape[r - row]?.[c - col] === 1 ? name : cell)));
}

/** Removes every full row and adds empty rows at the top to keep the height constant. */
export function clearLines(grid: Grid): ClearResult {
  const remaining = grid.filter((cells) => cells.some((cell) => cell === null));
  const linesCleared = grid.length - remaining.length;
  const padding = Array.from({ length: linesCleared }, createEmptyRow);
  return { grid: [...padding, ...remaining], linesCleared };
}
