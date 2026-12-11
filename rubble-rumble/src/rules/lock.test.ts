import { describe, expect, it } from 'vitest';
import { createBoard, type Board, type BoardCell } from './cells';
import { lockAndClear } from './lock';

const rubble: BoardCell = { kind: 'rubble' };

describe('lockAndClear', () => {
  it('writes the piece into the board and clears nothing on a partial row', () => {
    const result = lockAndClear(createBoard(), { name: 'O', rotation: 0, row: 18, col: 0 });
    expect(result.linesCleared).toBe(0);
    expect(result.board[18]?.[0]).toEqual({ kind: 'tetromino', name: 'O' });
    expect(result.board[19]?.[1]).toEqual({ kind: 'tetromino', name: 'O' });
    expect(result.board[19]?.[2]).toBeNull();
  });

  it('clears the rows the piece completes and drops the rest', () => {
    // Bottom two rows full except columns 0 and 1; an O fills the gap.
    const gapRow: (BoardCell | null)[] = [null, null, ...Array<BoardCell>(8).fill(rubble)];
    const board: Board = [...createBoard().slice(0, 17), [rubble, ...Array<null>(9).fill(null)], gapRow, gapRow];
    const result = lockAndClear(board, { name: 'O', rotation: 0, row: 18, col: 0 });
    expect(result.linesCleared).toBe(2);
    expect(result.board).toHaveLength(20);
    expect(result.board[19]?.[0]).toEqual(rubble);
    expect(result.board[18]?.every((cell) => cell === null)).toBe(true);
  });

  it('banks the charges of the cleared rows, top to bottom and left to right', () => {
    const charge = (name: 'spike' | 'tilt' | 'rubble'): BoardCell => ({ kind: 'charge', charge: name });
    const gapRow = (charges: Readonly<Record<number, BoardCell>>): (BoardCell | null)[] =>
      Array.from({ length: 10 }, (_, col) => (col < 2 ? null : (charges[col] ?? rubble)));
    const board: Board = [
      ...createBoard().slice(0, 17),
      // A charge in a row that does not clear stays on the board and is not banked.
      [charge('rubble'), ...Array<null>(9).fill(null)],
      gapRow({ 8: charge('tilt'), 3: charge('spike') }),
      gapRow({ 5: charge('rubble') }),
    ];
    const result = lockAndClear(board, { name: 'O', rotation: 0, row: 18, col: 0 });
    expect(result.linesCleared).toBe(2);
    expect(result.banked).toEqual(['spike', 'tilt', 'rubble']);
    expect(result.board[19]?.[0]).toEqual(charge('rubble'));
  });

  it('banks nothing when no row clears', () => {
    expect(lockAndClear(createBoard(), { name: 'O', rotation: 0, row: 18, col: 0 }).banked).toEqual([]);
  });
});
