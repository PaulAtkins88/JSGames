import { describe, expect, it } from 'vitest';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard, type Board, type BoardCell } from './cells';
import { SWEEP_ROWS, settleStack, shieldIncoming, sweepRows } from './defence';

const block: BoardCell = { kind: 'tetromino', name: 'T' };
const rubble: BoardCell = { kind: 'rubble' };
const spike: BoardCell = { kind: 'charge', charge: 'spike' };

/** A board with the given squares set. */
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

const fullRow = (row: number): (readonly [number, number])[] =>
  Array.from({ length: BOARD_WIDTH }, (_, col) => [row, col] as const);

describe('sweepRows', () => {
  it('leaves an empty board empty', () => {
    expect(sweepRows(createBoard())).toEqual(createBoard());
  });

  it('removes the bottom two rows and drops everything above them by two', () => {
    const board = boardWith([
      [19, 0],
      [18, 1, rubble],
      [17, 2],
      [10, 5],
    ]);
    expect(sweepRows(board)).toEqual(
      boardWith([
        [19, 2],
        [12, 5],
      ]),
    );
    expect(SWEEP_ROWS).toBe(2);
  });

  it('loses the charges in the swept rows, and keeps those above', () => {
    const swept = sweepRows(
      boardWith([
        [19, 0, spike],
        [18, 4, spike],
        [17, 6, spike],
      ]),
    );
    expect(swept).toEqual(boardWith([[19, 6, spike]]));
  });

  it('keeps the board size, with empty rows on top', () => {
    const swept = sweepRows(boardWith([...fullRow(19), ...fullRow(0)]));
    expect(swept).toHaveLength(BOARD_HEIGHT);
    expect(swept[0]?.every((cell) => cell === null)).toBe(true);
    expect(swept[1]?.every((cell) => cell === null)).toBe(true);
    expect(swept[2]?.every((cell) => cell !== null)).toBe(true);
  });

  it('does not change the board it was given', () => {
    const board = boardWith([[19, 0]]);
    sweepRows(board);
    expect(board).toEqual(boardWith([[19, 0]]));
  });
});

describe('settleStack', () => {
  it('leaves an empty board empty', () => {
    expect(settleStack(createBoard())).toEqual(createBoard());
  });

  it('drops floating squares straight down to the floor', () => {
    expect(settleStack(boardWith([[5, 3]]))).toEqual(boardWith([[19, 3]]));
  });

  it('keeps the order of the squares in a column, charges included', () => {
    const board = boardWith([
      [2, 4, block],
      [9, 4, spike],
      [12, 4, rubble],
      [3, 7, rubble],
    ]);
    expect(settleStack(board)).toEqual(
      boardWith([
        [17, 4, block],
        [18, 4, spike],
        [19, 4, rubble],
        [19, 7, rubble],
      ]),
    );
  });

  it('leaves full columns where they are', () => {
    const column = Array.from({ length: BOARD_HEIGHT }, (_, row) => [row, 0] as const);
    const board = boardWith(column);
    expect(settleStack(board)).toEqual(board);
  });

  it('leaves a settled board as it is', () => {
    const board = boardWith([
      [19, 0],
      [19, 1],
      [18, 1],
    ]);
    expect(settleStack(board)).toEqual(board);
  });

  it('can fill a row, which then stays until the next lock clears it', () => {
    // Nine squares on the floor, and the tenth floating above the tenth column.
    const board = boardWith([...fullRow(19).slice(0, 9), [10, 9]]);
    const settled = settleStack(board);
    expect(settled[19]?.every((cell) => cell !== null)).toBe(true);
    expect(settled).toEqual(boardWith(fullRow(19)));
  });

  it('does not change the board it was given', () => {
    const board = boardWith([[5, 3]]);
    settleStack(board);
    expect(board).toEqual(boardWith([[5, 3]]));
  });
});

describe('shieldIncoming', () => {
  it('keeps only Sweep and Settle, in order', () => {
    expect(shieldIncoming(['spike', 'sweep', 'tilt', 'settle', 'sweep'])).toEqual(['sweep', 'settle', 'sweep']);
  });

  it('empties a list of attacks, and an empty list', () => {
    expect(shieldIncoming(['spike', 'tilt'])).toEqual([]);
    expect(shieldIncoming([])).toEqual([]);
  });
});
