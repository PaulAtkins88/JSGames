import { describe, expect, it } from 'vitest';
import { lockPiece } from '../../../src/shared/blocks/grid';
import { createBoard, type Board } from '../rules/cells';
import { boardRowsSchema, decodeBoard, encodeBoard } from './boardRows';

const board: Board = [
  ...createBoard().slice(0, 17),
  [
    { kind: 'charge', charge: 'rubble' },
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    { kind: 'charge', charge: 'shield' },
  ],
  [{ kind: 'rubble' }, { kind: 'rubble' }, null, null, null, null, null, null, null, { kind: 'rubble' }],
  lockPiece(createBoard(), { kind: 'tetromino', name: 'T' }, [[1, 1, 1]], 19, 0)[19] ?? [],
];

describe('encodeBoard', () => {
  it('writes one character per square, top row first', () => {
    const rows = encodeBoard(board);
    expect(rows).toHaveLength(20);
    expect(rows[0]).toBe('..........');
    expect(rows.slice(17)).toEqual(['a........h', 'xx.......x', 'TTT.......']);
  });

  it('gives rows the schema accepts', () => {
    expect(boardRowsSchema.safeParse(encodeBoard(board)).success).toBe(true);
  });
});

describe('decodeBoard', () => {
  it('reads back what encodeBoard wrote', () => {
    expect(decodeBoard(encodeBoard(board))).toEqual(board);
  });
});

describe('boardRowsSchema', () => {
  const empty = encodeBoard(createBoard());

  it.each([
    ['too few rows', empty.slice(1)],
    ['a short row', ['.........', ...empty.slice(1)]],
    ['an unknown character', ['....?.....', ...empty.slice(1)]],
  ])('refuses %s', (_, rows) => {
    expect(boardRowsSchema.safeParse(rows).success).toBe(false);
  });
});
