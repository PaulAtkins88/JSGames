import { describe, expect, it } from 'vitest';
import { clearLines } from '../../../src/shared/blocks/grid';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard, type Board, type BoardCell } from './cells';

const tetromino: BoardCell = { kind: 'tetromino', name: 'T' };
const rubble: BoardCell = { kind: 'rubble' };
const charge: BoardCell = { kind: 'charge', charge: 'spike' };

describe('createBoard', () => {
  it('is an empty 10 x 20 board', () => {
    const board = createBoard();
    expect(board).toHaveLength(BOARD_HEIGHT);
    expect(board.every((row) => row.length === BOARD_WIDTH && row.every((cell) => cell === null))).toBe(true);
  });
});

describe('clearLines on a board', () => {
  it('clears a full mixed row, keeps a rubble row with a gap, and reports the count', () => {
    const mixedRow: BoardCell[] = [
      tetromino,
      tetromino,
      rubble,
      rubble,
      charge,
      tetromino,
      rubble,
      tetromino,
      charge,
      rubble,
    ];
    const rubbleRow: (BoardCell | null)[] = [null, ...Array<BoardCell>(BOARD_WIDTH - 1).fill(rubble)];
    const board: Board = [...createBoard().slice(0, BOARD_HEIGHT - 2), rubbleRow, mixedRow];

    const result = clearLines(board);

    expect(result.linesCleared).toBe(1);
    expect(result.grid).toEqual([...createBoard().slice(0, BOARD_HEIGHT - 1), rubbleRow]);
  });
});
