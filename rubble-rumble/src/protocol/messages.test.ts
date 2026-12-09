import { describe, expect, it } from 'vitest';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard } from '../rules/cells';
import { MAX_INCOMING_ROWS } from '../rules/rubble';
import { encodeBoard } from './boardRows';
import {
  decodeClientMessage,
  CLOSING_ERROR_CODES,
  decodeServerMessage,
  encodeMessage,
  ERROR_CODES,
  isClosingError,
  MAX_MESSAGE_LENGTH,
  MAX_PLAYER_NAME_LENGTH,
  MAX_SEATS,
  PROTOCOL_VERSION,
  SEATS,
  type ServerMessage,
} from './messages';

const json = (value: object): string => JSON.stringify(value);
const create = (fields: object = {}): string =>
  json({ type: 'createRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'Paul', ...fields });

describe('decodeClientMessage', () => {
  it('reads createRoom and trims the name', () => {
    expect(decodeClientMessage(create({ playerName: '  Paul  ' }))).toEqual({
      ok: true,
      message: { type: 'createRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'Paul' },
    });
  });

  it('reads joinRoom with a valid code', () => {
    const text = json({ type: 'joinRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'Sam', roomCode: 'AB2Z' });
    expect(decodeClientMessage(text)).toEqual({
      ok: true,
      message: { type: 'joinRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'Sam', roomCode: 'AB2Z' },
    });
  });

  it.each([
    { type: 'setReady', ready: true },
    { type: 'startRound' },
    { type: 'lock', pieceIndex: 0, rotation: 3, row: 18, col: -1 },
    { type: 'aim', seat: 4 },
  ])('reads $type', (message) => {
    expect(decodeClientMessage(json(message))).toEqual({ ok: true, message });
  });

  it('gives protocolMismatch for another version, even when the rest is not understood', () => {
    expect(decodeClientMessage(create({ protocolVersion: PROTOCOL_VERSION + 1 }))).toEqual({
      ok: false,
      code: 'protocolMismatch',
    });
    expect(decodeClientMessage(json({ type: 'somethingNew', protocolVersion: 0 }))).toEqual({
      ok: false,
      code: 'protocolMismatch',
    });
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['an unknown type', json({ type: 'dance' })],
    ['a missing version', json({ type: 'createRoom', playerName: 'Paul' })],
    ['an empty name', create({ playerName: '   ' })],
    ['a name over 16 characters', create({ playerName: 'A'.repeat(17) })],
    ['a name with a control character', create({ playerName: 'Pa\nul' })],
    ['a name of only zero-width spaces', create({ playerName: '​​' })],
    ['a name with a bidi override', create({ playerName: '‮luap' })],
    [
      'a code outside the alphabet',
      json({ type: 'joinRoom', protocolVersion: PROTOCOL_VERSION, playerName: 'Sam', roomCode: 'AB0Z' }),
    ],
    ['a message over the size limit', create({ padding: 'x'.repeat(MAX_MESSAGE_LENGTH) })],
    ['setReady without a flag', json({ type: 'setReady' })],
    ['a lock with a rotation of 4', json({ type: 'lock', pieceIndex: 0, rotation: 4, row: 0, col: 0 })],
    ['a lock with a negative piece index', json({ type: 'lock', pieceIndex: -1, rotation: 0, row: 0, col: 0 })],
    ['an aim at seat 7', json({ type: 'aim', seat: 7 })],
    ['an aim without a seat', json({ type: 'aim' })],
    ['a lock with a fractional row', json({ type: 'lock', pieceIndex: 0, rotation: 0, row: 1.5, col: 0 })],
  ])('gives invalidMessage for %s', (_, text) => {
    expect(decodeClientMessage(text)).toEqual({ ok: false, code: 'invalidMessage' });
  });
});

describe('decodeServerMessage', () => {
  const messages: readonly ServerMessage[] = [
    { type: 'welcome', roomCode: 'AB2Z', seat: 1 },
    {
      type: 'roomState',
      roomCode: 'AB2Z',
      hostSeat: 1,
      phase: 'lobby',
      players: [
        { seat: 1, name: 'Paul', ready: true, tally: 2, inRound: false },
        { seat: 2, name: 'Sam', ready: false, tally: 0, inRound: false },
      ],
    },
    { type: 'roundStarting', seed: 0xffff_ffff, countdownMs: 3000 },
    { type: 'lockAccepted', pieceIndex: 4, linesCleared: 2, effects: [] },
    { type: 'lockAccepted', pieceIndex: 4, linesCleared: 2, effects: [{ kind: 'rubbleRows', gapColumns: [0] }] },
    { type: 'lockAccepted', pieceIndex: 4, linesCleared: 2, effects: [{ kind: 'rubbleRows', gapColumns: [9, 3] }] },
    { type: 'aimChanged', seat: 3 },
    { type: 'incoming', rows: 0 },
    { type: 'incoming', rows: MAX_INCOMING_ROWS },
    { type: 'lockRejected', pieceIndex: 5, reason: 'unreachable', board: encodeBoard(createBoard()) },
    { type: 'boardChanged', seat: 2, board: encodeBoard(createBoard()) },
    { type: 'roundOver', winner: 1 },
    { type: 'roundOver', winner: null },
    { type: 'error', code: 'roomFull' },
    { type: 'error', code: 'notHost' },
  ];

  it.each(messages)('reads back what encodeMessage wrote: $type', (message) => {
    expect(decodeServerMessage(encodeMessage(message))).toEqual(message);
  });

  it('fits the largest roomState in the size limit', () => {
    // A quote or backslash doubles when JSON escapes it, so this is the longest name on the wire.
    const name = '"'.repeat(MAX_PLAYER_NAME_LENGTH);
    const message: ServerMessage = {
      type: 'roomState',
      roomCode: 'AB2Z',
      hostSeat: 1,
      phase: 'playing',
      players: SEATS.map((seat) => ({ seat, name, ready: false, tally: 999_999, inRound: false })),
    };
    expect(message.players).toHaveLength(MAX_SEATS);
    expect(encodeMessage(message).length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(decodeServerMessage(encodeMessage(message))).toEqual(message);
  });

  it('returns null for a message it does not understand', () => {
    expect(decodeServerMessage(json({ type: 'error', code: 'meltdown' }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'welcome', roomCode: 'AB2Z', seat: 7 }))).toBeNull();
    expect(
      decodeServerMessage(json({ type: 'lockAccepted', pieceIndex: 0, linesCleared: 0, effects: [{}] })),
    ).toBeNull();
    expect(decodeServerMessage('{')).toBeNull();
  });

  const accepted = (gapColumns: readonly number[]): string =>
    json({
      type: 'lockAccepted',
      pieceIndex: 0,
      linesCleared: 0,
      effects: [{ kind: 'rubbleRows', gapColumns }],
    });

  it('accepts rubble rows of 1 to 20 gap columns and rejects 0, 21, or a column outside the board', () => {
    expect(decodeServerMessage(accepted([0]))).not.toBeNull();
    expect(decodeServerMessage(accepted(Array.from({ length: BOARD_HEIGHT }, () => 5)))).not.toBeNull();
    expect(decodeServerMessage(accepted([]))).toBeNull();
    expect(decodeServerMessage(accepted(Array.from({ length: BOARD_HEIGHT + 1 }, () => 5)))).toBeNull();
    expect(decodeServerMessage(accepted([BOARD_WIDTH]))).toBeNull();
    expect(decodeServerMessage(accepted([-1]))).toBeNull();
  });

  it('bounds aimChanged and incoming', () => {
    expect(decodeServerMessage(json({ type: 'aimChanged', seat: 0 }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: -1 }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: MAX_INCOMING_ROWS + 1 }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: 1.5 }))).toBeNull();
  });
});

describe('isClosingError', () => {
  it('closes only on the closing codes', () => {
    for (const code of ERROR_CODES) {
      expect(isClosingError(code)).toBe(CLOSING_ERROR_CODES.some((closing) => closing === code));
    }
    expect(isClosingError('notHost')).toBe(false);
    expect(isClosingError('cannotStart')).toBe(false);
  });
});
