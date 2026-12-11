import { describe, expect, it } from 'vitest';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard, type Board } from './cells';
import { addIncoming, addRubbleRows, attackRows, cancelIncoming, MAX_INCOMING_ROWS } from './rubble';

describe('attackRows', () => {
  it.each([
    [0, 0],
    [1, 0],
    [2, 1],
    [3, 2],
    [4, 3],
    [6, 3],
    [BOARD_HEIGHT, 3],
  ])('makes %i lines cleared into %i rows', (cleared, rows) => {
    expect(attackRows(cleared)).toBe(rows);
  });
});

describe('cancelIncoming', () => {
  it.each([
    { attack: 3, incoming: 1, expected: { incoming: 0, sent: 2 } },
    { attack: 3, incoming: 3, expected: { incoming: 0, sent: 0 } },
    { attack: 1, incoming: 4, expected: { incoming: 3, sent: 0 } },
    { attack: 2, incoming: 0, expected: { incoming: 0, sent: 2 } },
    { attack: 0, incoming: 2, expected: { incoming: 2, sent: 0 } },
  ])('attack $attack against incoming $incoming', ({ attack, incoming, expected }) => {
    expect(cancelIncoming(attack, incoming)).toEqual(expected);
  });
});

describe('addIncoming', () => {
  it('adds rows', () => {
    expect(addIncoming(2, 3)).toBe(5);
  });

  it('stops at the cap', () => {
    expect(addIncoming(MAX_INCOMING_ROWS - 1, 3)).toBe(MAX_INCOMING_ROWS);
    expect(addIncoming(MAX_INCOMING_ROWS, 1)).toBe(MAX_INCOMING_ROWS);
  });
});

describe('addRubbleRows', () => {
  const rowWithGap = (gap: number) =>
    Array.from({ length: BOARD_WIDTH }, (_, col) => (col === gap ? null : { kind: 'rubble' as const }));

  it('puts the first gap column on the highest new row and the last on the bottom', () => {
    const { board, overflowed } = addRubbleRows(createBoard(), [2, 7]);
    expect(board.slice(-2)).toEqual([rowWithGap(2), rowWithGap(7)]);
    expect(board).toHaveLength(BOARD_HEIGHT);
    expect(overflowed).toBe(false);
  });

  it('lifts the existing rows by the number added', () => {
    const marked: Board = createBoard().map((row, index) =>
      index === 19 ? [{ kind: 'rubble' }, ...row.slice(1)] : row,
    );
    const { board } = addRubbleRows(marked, [0]);
    expect(board[18]).toEqual(marked[19]);
    expect(board[19]).toEqual(rowWithGap(0));
  });

  it('overflows only when a solid square is pushed off the top', () => {
    const top = (cell: Board[number][number]): Board =>
      createBoard().map((row, index) => (index === 0 ? [cell, ...row.slice(1)] : row));
    expect(addRubbleRows(top(null), [1]).overflowed).toBe(false);
    expect(addRubbleRows(top({ kind: 'rubble' }), [1]).overflowed).toBe(true);
    expect(addRubbleRows(top({ kind: 'rubble' }), [1]).board).toHaveLength(BOARD_HEIGHT);
  });
});
