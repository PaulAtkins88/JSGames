import { describe, expect, it } from 'vitest';
import { GRID_HEIGHT, GRID_WIDTH, canMoveTo, clearLines, createGrid, lockPiece, type Cell, type Grid } from './grid';
import { TETROMINOES, type Shape } from './tetrominoes';

const fullRow = (): Cell[] => Array<Cell>(GRID_WIDTH).fill('I');
const gapRow = (): Cell[] => [null, ...Array<Cell>(GRID_WIDTH - 1).fill('I')];

/** Builds a grid whose bottom rows are the given rows, with empty rows above. */
function gridWithBottomRows(...rows: Cell[][]): Grid {
  const empty = createGrid().slice(0, GRID_HEIGHT - rows.length);
  return [...empty, ...rows];
}

describe('createGrid', () => {
  it('is an empty grid of the right size', () => {
    const grid = createGrid();
    expect(grid).toHaveLength(GRID_HEIGHT);
    expect(grid.every((row) => row.length === GRID_WIDTH && row.every((cell) => cell === null))).toBe(true);
  });
});

describe('canMoveTo', () => {
  const { shape } = TETROMINOES.O;

  it('allows a position fully inside an empty grid', () => {
    expect(canMoveTo(createGrid(), 0, 0, shape)).toBe(true);
    expect(canMoveTo(createGrid(), GRID_HEIGHT - 2, GRID_WIDTH - 2, shape)).toBe(true);
  });

  it('rejects positions outside each edge', () => {
    const grid = createGrid();
    expect(canMoveTo(grid, 0, -1, shape)).toBe(false);
    expect(canMoveTo(grid, 0, GRID_WIDTH - 1, shape)).toBe(false);
    expect(canMoveTo(grid, -1, 0, shape)).toBe(false);
    expect(canMoveTo(grid, GRID_HEIGHT - 1, 0, shape)).toBe(false);
  });

  it('rejects overlap with a locked square', () => {
    const grid = gridWithBottomRows(gapRow());
    expect(canMoveTo(grid, GRID_HEIGHT - 2, 1, shape)).toBe(false);
  });

  it('ignores empty squares of the shape when checking bounds and collisions', () => {
    const rightColumnOnly: Shape = [
      [0, 1],
      [0, 1],
    ];
    // The empty left column may hang over the edge.
    expect(canMoveTo(createGrid(), 0, -1, rightColumnOnly)).toBe(true);
    const blocked: Grid = [['I', ...Array<Cell>(GRID_WIDTH - 1).fill(null)], ...createGrid().slice(1)];
    expect(canMoveTo(blocked, 0, -1, rightColumnOnly)).toBe(false);
    expect(canMoveTo(blocked, 0, 0, rightColumnOnly)).toBe(true);
  });
});

describe('lockPiece', () => {
  it('writes the shape into a new grid without mutating the original', () => {
    const original = createGrid();
    const locked = lockPiece(original, 'T', TETROMINOES.T.shape, 5, 3);
    expect(locked[5]?.[4]).toBe('T');
    expect(locked[6]?.slice(3, 6)).toEqual(['T', 'T', 'T']);
    expect(locked[5]?.[3]).toBeNull();
    expect(original[5]?.[4]).toBeNull();
  });
});

describe('clearLines', () => {
  it('clears nothing when no row is full', () => {
    const grid = gridWithBottomRows(gapRow());
    const result = clearLines(grid);
    expect(result.linesCleared).toBe(0);
    expect(result.grid).toEqual(grid);
  });

  it('clears one row and drops the rows above it', () => {
    const result = clearLines(gridWithBottomRows(gapRow(), fullRow()));
    expect(result.linesCleared).toBe(1);
    expect(result.grid).toHaveLength(GRID_HEIGHT);
    expect(result.grid.at(-1)).toEqual(gapRow());
    expect(result.grid[0]?.every((cell) => cell === null)).toBe(true);
  });

  it('clears two non-adjacent full rows and keeps the row between them', () => {
    const result = clearLines(gridWithBottomRows(fullRow(), gapRow(), fullRow()));
    expect(result.linesCleared).toBe(2);
    expect(result.grid).toHaveLength(GRID_HEIGHT);
    expect(result.grid.at(-1)).toEqual(gapRow());
    expect(result.grid.at(-2)?.every((cell) => cell === null)).toBe(true);
  });

  it('clears four rows at once', () => {
    const result = clearLines(gridWithBottomRows(gapRow(), fullRow(), fullRow(), fullRow(), fullRow()));
    expect(result.linesCleared).toBe(4);
    expect(result.grid).toHaveLength(GRID_HEIGHT);
    expect(result.grid.at(-1)).toEqual(gapRow());
  });

  it('clears every row of a completely full grid', () => {
    const result = clearLines(Array.from({ length: GRID_HEIGHT }, fullRow));
    expect(result.linesCleared).toBe(GRID_HEIGHT);
    expect(result.grid).toEqual(createGrid());
  });
});
