import type { Shape } from './tetrominoes';

/** A rectangular board. An empty square is null; any other value is a solid square of type C. */
export type Grid<C> = readonly (readonly (C | null)[])[];

export interface ClearResult<C> {
  readonly grid: Grid<C>;
  readonly linesCleared: number;
}

const createEmptyRow = <C>(width: number): (C | null)[] => Array<C | null>(width).fill(null);

export function createGrid<C>(width: number, height: number): Grid<C> {
  return Array.from({ length: height }, () => createEmptyRow<C>(width));
}

export const gridWidth = <C>(grid: Grid<C>): number => grid[0]?.length ?? 0;
export const gridHeight = <C>(grid: Grid<C>): number => grid.length;

/** True if the shape, with its top-left corner at (row, col), is inside the grid and overlaps nothing. */
export function canMoveTo<C>(grid: Grid<C>, row: number, col: number, shape: Shape): boolean {
  const width = gridWidth(grid);
  const height = gridHeight(grid);
  for (const [r, shapeRow] of shape.entries()) {
    for (const [c, filled] of shapeRow.entries()) {
      if (filled === 0) {
        continue;
      }
      const y = row + r;
      const x = col + c;
      if (y < 0 || y >= height || x < 0 || x >= width) {
        return false;
      }
      // Anything other than an explicit empty (null) square blocks the move. This also
      // rejects non-integer positions, because indexing at 1.5 gives undefined.
      if (grid[y]?.[x] !== null) {
        return false;
      }
    }
  }
  return true;
}

/** Returns a new grid with `cell` written into every filled square of the shape at (row, col). */
export function lockPiece<C>(grid: Grid<C>, cell: C, shape: Shape, row: number, col: number): Grid<C> {
  return grid.map((cells, r) => cells.map((existing, c) => (shape[r - row]?.[c - col] === 1 ? cell : existing)));
}

/** Removes every full row and adds empty rows at the top to keep the height constant. */
export function clearLines<C>(grid: Grid<C>): ClearResult<C> {
  const remaining = grid.filter((cells) => cells.some((cell) => cell === null));
  const linesCleared = grid.length - remaining.length;
  const padding = Array.from({ length: linesCleared }, () => createEmptyRow<C>(gridWidth(grid)));
  return { grid: [...padding, ...remaining], linesCleared };
}
