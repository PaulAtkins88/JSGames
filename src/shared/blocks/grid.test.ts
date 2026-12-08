import { describe, expect, it } from 'vitest';
import { canMoveTo, clearLines, createGrid, gridHeight, gridWidth, lockPiece, type Grid } from './grid';
import { TETROMINO_SHAPES } from './tetrominoes';

type Cell = 'x';

const fullRow = (width: number): (Cell | null)[] => Array<Cell>(width).fill('x');
const gapRow = (width: number): (Cell | null)[] => [null, ...Array<Cell>(width - 1).fill('x')];

/** Builds a grid whose bottom rows are the given rows, with empty rows above. */
function withBottomRows(width: number, height: number, ...rows: (Cell | null)[][]): Grid<Cell> {
  return [...createGrid<Cell>(width, height).slice(0, height - rows.length), ...rows];
}

const SIZES = [
  { width: 10, height: 20 },
  { width: 6, height: 5 },
] as const;

describe.each(SIZES)('on a $width x $height grid', ({ width, height }) => {
  const shape = TETROMINO_SHAPES.O;

  describe('createGrid', () => {
    it('is empty and the size comes from the grid itself', () => {
      const grid = createGrid<Cell>(width, height);
      expect(gridWidth(grid)).toBe(width);
      expect(gridHeight(grid)).toBe(height);
      expect(grid.every((row) => row.every((cell) => cell === null))).toBe(true);
    });
  });

  describe('canMoveTo', () => {
    it('allows positions fully inside, including the far corners', () => {
      const grid = createGrid<Cell>(width, height);
      expect(canMoveTo(grid, 0, 0, shape)).toBe(true);
      expect(canMoveTo(grid, height - 2, width - 2, shape)).toBe(true);
    });

    it('rejects positions outside each edge', () => {
      const grid = createGrid<Cell>(width, height);
      expect(canMoveTo(grid, 0, -1, shape)).toBe(false);
      expect(canMoveTo(grid, 0, width - 1, shape)).toBe(false);
      expect(canMoveTo(grid, -1, 0, shape)).toBe(false);
      expect(canMoveTo(grid, height - 1, 0, shape)).toBe(false);
    });

    it('rejects overlap with a solid square', () => {
      const grid = withBottomRows(width, height, gapRow(width));
      expect(canMoveTo(grid, height - 2, 1, shape)).toBe(false);
      expect(canMoveTo(grid, height - 3, 1, shape)).toBe(true);
    });

    it('rejects non-integer positions without throwing', () => {
      const grid = createGrid<Cell>(width, height);
      expect(canMoveTo(grid, 1.5, 1, shape)).toBe(false);
      expect(canMoveTo(grid, 1, 1.5, shape)).toBe(false);
      expect(canMoveTo(grid, Number.NaN, 1, shape)).toBe(false);
    });
  });

  describe('lockPiece', () => {
    it('writes the cell into each filled square only', () => {
      const grid = lockPiece(createGrid<Cell>(width, height), 'x', TETROMINO_SHAPES.T, 2, 1);
      const filled = grid.flatMap((cells, r) => cells.flatMap((cell, c) => (cell === null ? [] : [[r, c]])));
      expect(filled).toEqual([
        [2, 2],
        [3, 1],
        [3, 2],
        [3, 3],
      ]);
    });

    it('does not mutate the input grid', () => {
      const grid = createGrid<Cell>(width, height);
      const locked = lockPiece(grid, 'x', shape, 0, 0);
      expect(locked).not.toBe(grid);
      expect(grid.every((row) => row.every((cell) => cell === null))).toBe(true);
    });
  });

  describe('clearLines', () => {
    it('clears nothing and keeps the grid when no row is full', () => {
      const grid = withBottomRows(width, height, gapRow(width));
      expect(clearLines(grid)).toEqual({ grid, linesCleared: 0 });
    });

    it('clears one full row and pads the top at the grid width', () => {
      const result = clearLines(withBottomRows(width, height, gapRow(width), fullRow(width)));
      expect(result.linesCleared).toBe(1);
      expect(result.grid).toEqual(withBottomRows(width, height, gapRow(width)));
      expect(gridHeight(result.grid)).toBe(height);
      expect(gridWidth(result.grid)).toBe(width);
    });

    it('clears several non-adjacent rows and keeps the rows between them in order', () => {
      const result = clearLines(
        withBottomRows(width, height, fullRow(width), gapRow(width), fullRow(width), gapRow(width), fullRow(width)),
      );
      expect(result.linesCleared).toBe(3);
      expect(result.grid).toEqual(withBottomRows(width, height, gapRow(width), gapRow(width)));
    });
  });
});
