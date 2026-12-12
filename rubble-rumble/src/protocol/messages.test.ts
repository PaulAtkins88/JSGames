import { describe, expect, it } from 'vitest';
import { BOARD_HEIGHT, BOARD_WIDTH, createBoard } from '../rules/cells';
import { BANK_SIZE, LANDING_CHARGES, MAX_CHARGES_PER_LOCK, MAX_INCOMING_CHARGES } from '../rules/charges';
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
const TOKEN = 'abcdefghijklmnopqrstu_';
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

  it('reads rejoinRoom with a token', () => {
    const message = { type: 'rejoinRoom', protocolVersion: PROTOCOL_VERSION, roomCode: 'AB2Z', reconnectToken: TOKEN };
    expect(decodeClientMessage(json(message))).toEqual({ ok: true, message });
  });

  it.each([
    { type: 'leave' },
    { type: 'setReady', ready: true },
    { type: 'startRound' },
    { type: 'lock', pieceIndex: 0, rotation: 3, row: 18, col: -1 },
    { type: 'aim', seat: 4 },
    { type: 'fireCharge', at: 'aim' },
    { type: 'fireCharge', at: 'self' },
    { type: 'cycleBank' },
  ])('reads $type', (message) => {
    expect(decodeClientMessage(json(message))).toEqual({ ok: true, message });
  });

  it('gives an old version 1 client protocolMismatch', () => {
    expect(decodeClientMessage(create({ protocolVersion: 1 }))).toEqual({ ok: false, code: 'protocolMismatch' });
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
    ['a fireCharge at the wall', json({ type: 'fireCharge', at: 'wall' })],
    ['a fireCharge without a target', json({ type: 'fireCharge' })],
    ['a lock with a fractional row', json({ type: 'lock', pieceIndex: 0, rotation: 0, row: 1.5, col: 0 })],
    [
      'a rejoinRoom with a short token',
      json({ type: 'rejoinRoom', protocolVersion: PROTOCOL_VERSION, roomCode: 'AB2Z', reconnectToken: 'abc' }),
    ],
    [
      'a rejoinRoom with a padded token',
      json({ type: 'rejoinRoom', protocolVersion: PROTOCOL_VERSION, roomCode: 'AB2Z', reconnectToken: `${TOKEN}=` }),
    ],
    [
      'a rejoinRoom without a code',
      json({ type: 'rejoinRoom', protocolVersion: PROTOCOL_VERSION, reconnectToken: TOKEN }),
    ],
  ])('gives invalidMessage for %s', (_, text) => {
    expect(decodeClientMessage(text)).toEqual({ ok: false, code: 'invalidMessage' });
  });
});

describe('decodeServerMessage', () => {
  const messages: readonly ServerMessage[] = [
    { type: 'welcome', roomCode: 'AB2Z', seat: 1, reconnectToken: TOKEN },
    {
      type: 'roomState',
      roomCode: 'AB2Z',
      hostSeat: 1,
      phase: 'lobby',
      players: [
        { seat: 1, name: 'Paul', ready: true, tally: 2, inRound: false, connected: true },
        { seat: 2, name: 'Sam', ready: false, tally: 0, inRound: false, connected: false },
      ],
    },
    { type: 'roundStarting', seed: 0xffff_ffff, countdownMs: 3000 },
    { type: 'lockAccepted', pieceIndex: 4, linesCleared: 2, effects: [] },
    { type: 'lockAccepted', pieceIndex: 4, linesCleared: 2, effects: [{ kind: 'rubbleRows', gapColumns: [0] }] },
    { type: 'lockAccepted', pieceIndex: 4, linesCleared: 2, effects: [{ kind: 'rubbleRows', gapColumns: [9, 3] }] },
    { type: 'aimChanged', seat: 3 },
    { type: 'incoming', rows: 0, charges: [] },
    { type: 'incoming', rows: MAX_INCOMING_ROWS, charges: ['spike', 'tilt'] },
    { type: 'incoming', rows: 1, charges: ['sweep', 'settle', 'spike'] },
    { type: 'echoChanged', armed: true },
    { type: 'echoChanged', armed: false },
    { type: 'leechMissed' },
    { type: 'lockAccepted', pieceIndex: 4, linesCleared: 0, effects: [{ kind: 'sweep' }, { kind: 'settle' }] },
    { type: 'bankChanged', bank: [] },
    { type: 'bankChanged', bank: ['rubble', 'spike', 'tilt', 'shield', 'echo'] },
    {
      type: 'lockAccepted',
      pieceIndex: 4,
      linesCleared: 4,
      effects: [
        { kind: 'chargesPlaced', charges: [{ row: 19, col: 0, charge: 'spike' }] },
        { kind: 'rubbleRows', gapColumns: [2] },
        { kind: 'spike', column: 9 },
        { kind: 'tilt', direction: -1 },
        { kind: 'tilt', direction: 1 },
        { kind: 'sweep' },
        { kind: 'settle' },
      ],
    },
    { type: 'lockRejected', pieceIndex: 5, reason: 'unreachable', board: encodeBoard(createBoard()) },
    { type: 'lockRejected', pieceIndex: 0, reason: 'tooSoon', board: encodeBoard(createBoard()) },
    {
      type: 'forcedLock',
      pieceIndex: 7,
      rotation: 0,
      row: 18,
      col: 3,
      linesCleared: 1,
      effects: [{ kind: 'rubbleRows', gapColumns: [4] }],
    },
    { type: 'roundSnapshot', seed: 12, startsInMs: 1500, own: null },
    {
      type: 'roundSnapshot',
      seed: 12,
      startsInMs: 0,
      own: {
        pieceIndex: 30,
        linesCleared: 41,
        board: encodeBoard(createBoard()),
        bank: ['echo', 'leech'],
        incoming: 3,
        incomingCharges: ['spike', 'sweep'],
        echo: true,
        aim: 4,
      },
    },
    { type: 'error', code: 'rateLimited' },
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
      players: SEATS.map((seat) => ({ seat, name, ready: false, tally: 999_999, inRound: false, connected: false })),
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

  const withEffects = (effects: readonly object[]): string =>
    json({ type: 'lockAccepted', pieceIndex: 0, linesCleared: 0, effects });

  it('refuses charge effects that do not fit the board', () => {
    expect(decodeServerMessage(withEffects([{ kind: 'tilt', direction: 0 }]))).toBeNull();
    expect(decodeServerMessage(withEffects([{ kind: 'tilt', direction: 2 }]))).toBeNull();
    expect(decodeServerMessage(withEffects([{ kind: 'spike', column: BOARD_WIDTH }]))).toBeNull();
    expect(decodeServerMessage(withEffects([{ kind: 'spike', column: -1 }]))).toBeNull();
    expect(decodeServerMessage(withEffects([{ kind: 'chargesPlaced', charges: [] }]))).toBeNull();
    expect(
      decodeServerMessage(
        withEffects([{ kind: 'chargesPlaced', charges: [{ row: BOARD_HEIGHT, col: 0, charge: 'tilt' }] }]),
      ),
    ).toBeNull();
    expect(
      decodeServerMessage(withEffects([{ kind: 'chargesPlaced', charges: [{ row: 0, col: 0, charge: 'dynamite' }] }])),
    ).toBeNull();
    const placed = { row: 0, col: 0, charge: 'tilt' };
    expect(
      decodeServerMessage(
        withEffects([
          { kind: 'chargesPlaced', charges: Array.from({ length: MAX_CHARGES_PER_LOCK + 1 }, () => placed) },
        ]),
      ),
    ).toBeNull();
  });

  it('refuses more waiting charges than the cap, and a bank of 6', () => {
    const charges = (count: number) => Array.from({ length: count }, () => 'spike');
    expect(
      decodeServerMessage(json({ type: 'incoming', rows: 0, charges: charges(MAX_INCOMING_CHARGES) })),
    ).not.toBeNull();
    expect(
      decodeServerMessage(json({ type: 'incoming', rows: 0, charges: charges(MAX_INCOMING_CHARGES + 1) })),
    ).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: 0, charges: ['rubble'] }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: 0 }))).toBeNull();
    expect(
      decodeServerMessage(json({ type: 'bankChanged', bank: Array.from({ length: BANK_SIZE + 1 }, () => 'tilt') })),
    ).toBeNull();
  });

  it('is on protocol version 4', () => {
    expect(PROTOCOL_VERSION).toBe(4);
  });

  it('reads the sweep and settle effects, and refuses an unknown one', () => {
    expect(decodeServerMessage(withEffects([{ kind: 'sweep' }, { kind: 'settle' }]))).toEqual({
      type: 'lockAccepted',
      pieceIndex: 0,
      linesCleared: 0,
      effects: [{ kind: 'sweep' }, { kind: 'settle' }],
    });
    expect(decodeServerMessage(withEffects([{ kind: 'shield' }]))).toBeNull();
  });

  it('reads echoChanged, and refuses one without a boolean', () => {
    expect(decodeServerMessage(json({ type: 'echoChanged', armed: true }))).toEqual({
      type: 'echoChanged',
      armed: true,
    });
    expect(decodeServerMessage(json({ type: 'echoChanged', armed: 1 }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'echoChanged' }))).toBeNull();
  });

  it('accepts Sweep and Settle waiting in incoming, up to the cap', () => {
    const full = Array.from({ length: MAX_INCOMING_CHARGES }, (_, index) => (index % 2 === 0 ? 'sweep' : 'settle'));
    expect(decodeServerMessage(json({ type: 'incoming', rows: 0, charges: full }))).not.toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: 0, charges: ['shield'] }))).toBeNull();
  });

  it('fits the largest lockAccepted in the size limit', () => {
    const message: ServerMessage = {
      type: 'lockAccepted',
      pieceIndex: 99_999,
      linesCleared: BOARD_HEIGHT,
      effects: [
        {
          kind: 'chargesPlaced',
          charges: Array.from({ length: MAX_CHARGES_PER_LOCK }, () => ({ row: 19, col: 9, charge: 'settle' as const })),
        },
        { kind: 'rubbleRows', gapColumns: Array.from({ length: BOARD_HEIGHT }, () => 9) },
        ...Array.from({ length: MAX_INCOMING_CHARGES }, () => ({ kind: 'tilt' as const, direction: -1 as const })),
      ],
    };
    expect(MAX_CHARGES_PER_LOCK).toBe(10);
    expect(encodeMessage(message).length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(decodeServerMessage(encodeMessage(message))).toEqual(message);
  });

  it('fits the largest forcedLock and roundSnapshot in the size limit', () => {
    const forced: ServerMessage = {
      type: 'forcedLock',
      pieceIndex: 99_999,
      rotation: 3,
      row: -2,
      col: -2,
      linesCleared: BOARD_HEIGHT,
      effects: [
        {
          kind: 'chargesPlaced',
          charges: Array.from({ length: MAX_CHARGES_PER_LOCK }, () => ({ row: 19, col: 9, charge: 'settle' as const })),
        },
        { kind: 'rubbleRows', gapColumns: Array.from({ length: BOARD_HEIGHT }, () => 9) },
        ...Array.from({ length: MAX_INCOMING_CHARGES }, () => ({ kind: 'tilt' as const, direction: -1 as const })),
      ],
    };
    const fullRow = 'abcdefghxZ';
    const snapshot: ServerMessage = {
      type: 'roundSnapshot',
      seed: 0xffff_ffff,
      startsInMs: 3000,
      own: {
        pieceIndex: 99_999,
        linesCleared: 99_999,
        board: Array.from({ length: BOARD_HEIGHT }, () => fullRow),
        bank: Array.from({ length: BANK_SIZE }, () => 'shield' as const),
        incoming: MAX_INCOMING_ROWS,
        incomingCharges: Array.from({ length: MAX_INCOMING_CHARGES }, () => LANDING_CHARGES[0]),
        echo: false,
        aim: 6,
      },
    };
    for (const message of [forced, snapshot]) {
      expect(encodeMessage(message).length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
      expect(decodeServerMessage(encodeMessage(message))).toEqual(message);
    }
  });

  it('refuses a welcome without a token and a snapshot past the countdown', () => {
    expect(decodeServerMessage(json({ type: 'welcome', roomCode: 'AB2Z', seat: 1 }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'roundSnapshot', seed: 1, startsInMs: 3001, own: null }))).toBeNull();
  });

  it('bounds aimChanged and incoming', () => {
    expect(decodeServerMessage(json({ type: 'aimChanged', seat: 0 }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: -1, charges: [] }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: MAX_INCOMING_ROWS + 1, charges: [] }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'incoming', rows: 1.5, charges: [] }))).toBeNull();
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
