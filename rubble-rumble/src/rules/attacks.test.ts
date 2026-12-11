import { describe, expect, it } from 'vitest';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard, type Board, type BoardCell } from './cells';
import { SPIKE_HEIGHT, addSpike, tiltStack } from './attacks';

const rubble: BoardCell = { kind: 'rubble' };
const block: BoardCell = { kind: 'tetromino', name: 'L' };

const boardWith = (squares: readonly (readonly [number, number, BoardCell?])[]): Board => {
  const rows = createBoard().map((cells) => [...cells]);
  for (const [row, col, cell] of squares) {
    const cells = rows[row];
    if (cells !== undefined) {
      cells[col] = cell ?? block;
    }
  }
  return rows;
};

const solidCount = (board: Board): number => board.flat().filter((cell) => cell !== null).length;

describe('addSpike', () => {
  it('stacks three rubble on the highest block of the column', () => {
    const board = boardWith([[15, 4]]);
    const { board: after, overflowed } = addSpike(board, 4);
    expect(overflowed).toBe(false);
    expect([12, 13, 14].map((row) => after[row]?.[4])).toEqual([rubble, rubble, rubble]);
    expect(after[15]?.[4]).toEqual(block);
    expect(after[11]?.[4]).toBeNull();
    expect(solidCount(after)).toBe(solidCount(board) + SPIKE_HEIGHT);
  });

  it('lands on the floor of an empty column', () => {
    const { board: after, overflowed } = addSpike(createBoard(), 7);
    expect(overflowed).toBe(false);
    expect([17, 18, 19].map((row) => after[row]?.[7])).toEqual([rubble, rubble, rubble]);
    expect(after[16]?.[7]).toBeNull();
  });

  it('leaves the other columns alone', () => {
    const board = boardWith([
      [19, 0],
      [19, 1],
    ]);
    const { board: after } = addSpike(board, 5);
    expect(after[19]?.[0]).toEqual(block);
    expect(after[19]?.[1]).toEqual(block);
    expect(after[19]?.[6]).toBeNull();
  });

  it('fits exactly when the column is 3 below the top', () => {
    const { overflowed, board } = addSpike(boardWith([[SPIKE_HEIGHT, 2]]), 2);
    expect(overflowed).toBe(false);
    expect(board[0]?.[2]).toEqual(rubble);
  });

  it('overflows when the column is within 3 of the top', () => {
    expect(addSpike(boardWith([[2, 2]]), 2).overflowed).toBe(true);
    expect(addSpike(boardWith([[0, 2]]), 2).overflowed).toBe(true);
  });

  it('does not change the board it was given', () => {
    const board = boardWith([[15, 4]]);
    addSpike(board, 4);
    expect(board).toEqual(boardWith([[15, 4]]));
  });
});

describe('tiltStack', () => {
  const board = boardWith([
    [19, 0],
    [19, 3],
    [19, 9],
    [18, 9],
    [10, 4, rubble],
  ]);
  const filled = (b: Board, row: number): number[] =>
    (b[row] ?? []).flatMap((cell, col) => (cell === null ? [] : [col]));

  it('shifts every row one column left, wrapping the first square round to the right', () => {
    const after = tiltStack(board, -1);
    expect(filled(after, 19)).toEqual([2, 8, 9]);
    expect(filled(after, 18)).toEqual([8]);
    expect(filled(after, 10)).toEqual([3]);
  });

  it('shifts every row one column right, wrapping the last square round to the left', () => {
    const after = tiltStack(board, 1);
    expect(filled(after, 19)).toEqual([0, 1, 4]);
    expect(filled(after, 18)).toEqual([0]);
    expect(filled(after, 10)).toEqual([5]);
  });

  it('keeps every row count, the board size and the cells', () => {
    for (const direction of [-1, 1] as const) {
      const after = tiltStack(board, direction);
      expect(after).toHaveLength(BOARD_HEIGHT);
      expect(after.every((cells) => cells.length === BOARD_WIDTH)).toBe(true);
      expect(after.map((cells) => cells.filter((cell) => cell !== null).length)).toEqual(
        board.map((cells) => cells.filter((cell) => cell !== null).length),
      );
    }
    expect(tiltStack(board, -1)[10]?.[3]).toEqual(rubble);
  });

  it('is undone by a tilt the other way, and never fills a row', () => {
    expect(tiltStack(tiltStack(board, 1), -1)).toEqual(board);
    const almostFull = createBoard().map((cells, row) =>
      row === 19 ? cells.map((_, col) => (col === 4 ? null : block)) : cells,
    );
    expect(tiltStack(almostFull, 1)[19]?.filter((cell) => cell === null)).toHaveLength(1);
  });
});
