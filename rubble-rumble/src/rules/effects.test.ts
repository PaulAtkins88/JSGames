import { describe, expect, it } from 'vitest';
import type { BoardEffect } from '../protocol/messages';
import { addSpike, tiltStack } from './attacks';
import { createBoard, type Board, type BoardCell } from './cells';
import { placeCharges } from './charges';
import { settleStack, sweepRows } from './defence';
import { applyEffect, applyEffects } from './effects';
import { addRubbleRows } from './rubble';

const block: BoardCell = { kind: 'tetromino', name: 'J' };

const boardWith = (squares: readonly (readonly [number, number])[]): Board => {
  const rows = createBoard().map((cells) => [...cells]);
  for (const [row, col] of squares) {
    const cells = rows[row];
    if (cells !== undefined) {
      cells[col] = block;
    }
  }
  return rows;
};

describe('applyEffect', () => {
  const board = boardWith([
    [19, 0],
    [19, 1],
  ]);

  it('places charges', () => {
    const charges = [{ row: 19, col: 1, charge: 'tilt' as const }];
    expect(applyEffect(board, { kind: 'chargesPlaced', charges })).toEqual({
      board: placeCharges(board, charges),
      overflowed: false,
    });
  });

  it('lands rubble rows', () => {
    expect(applyEffect(board, { kind: 'rubbleRows', gapColumns: [3, 4] })).toEqual(addRubbleRows(board, [3, 4]));
  });

  it('lands a spike', () => {
    expect(applyEffect(board, { kind: 'spike', column: 1 })).toEqual(addSpike(board, 1));
  });

  it('lands a tilt', () => {
    expect(applyEffect(board, { kind: 'tilt', direction: -1 })).toEqual({
      board: tiltStack(board, -1),
      overflowed: false,
    });
    expect(applyEffect(board, { kind: 'tilt', direction: 1 }).board).toEqual(tiltStack(board, 1));
  });

  it('lands a sweep', () => {
    expect(applyEffect(board, { kind: 'sweep' })).toEqual({ board: sweepRows(board), overflowed: false });
  });

  it('lands a settle', () => {
    const floating = boardWith([[5, 3]]);
    expect(applyEffect(floating, { kind: 'settle' })).toEqual({ board: settleStack(floating), overflowed: false });
    expect(applyEffect(floating, { kind: 'settle' }).board[19]?.[3]).toEqual(block);
  });
});

describe('applyEffects', () => {
  const board = boardWith([[19, 4]]);

  it('applies the effects in order', () => {
    const effects: readonly BoardEffect[] = [
      { kind: 'chargesPlaced', charges: [{ row: 19, col: 4, charge: 'spike' }] },
      { kind: 'rubbleRows', gapColumns: [0] },
      { kind: 'spike', column: 5 },
      { kind: 'tilt', direction: 1 },
      { kind: 'sweep' },
      { kind: 'settle' },
    ];
    const placed = placeCharges(board, [{ row: 19, col: 4, charge: 'spike' }]);
    const rows = addRubbleRows(placed, [0]).board;
    const spiked = addSpike(rows, 5).board;
    expect(applyEffects(board, effects)).toEqual({
      board: settleStack(sweepRows(tiltStack(spiked, 1))),
      overflowed: false,
    });
  });

  it('gives the board back with no effects', () => {
    expect(applyEffects(board, [])).toEqual({ board, overflowed: false });
  });

  it('stops after an overflow and applies nothing else', () => {
    const tall = boardWith([[1, 2]]);
    const landing = applyEffects(tall, [
      { kind: 'spike', column: 2 },
      { kind: 'tilt', direction: 1 },
      { kind: 'rubbleRows', gapColumns: [0] },
    ]);
    expect(landing.overflowed).toBe(true);
    expect(landing).toEqual(addSpike(tall, 2));
  });
});
