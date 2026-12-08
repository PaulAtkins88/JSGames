import { describe, expect, it } from 'vitest';
import {
  decodeClientMessage,
  decodeServerMessage,
  encodeMessage,
  MAX_MESSAGE_LENGTH,
  PROTOCOL_VERSION,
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
      players: [
        { seat: 1, name: 'Paul' },
        { seat: 2, name: 'Sam' },
      ],
    },
    { type: 'error', code: 'roomFull' },
  ];

  it.each(messages)('reads back what encodeMessage wrote: $type', (message) => {
    expect(decodeServerMessage(encodeMessage(message))).toEqual(message);
  });

  it('returns null for a message it does not understand', () => {
    expect(decodeServerMessage(json({ type: 'error', code: 'meltdown' }))).toBeNull();
    expect(decodeServerMessage(json({ type: 'welcome', roomCode: 'AB2Z', seat: 7 }))).toBeNull();
    expect(decodeServerMessage('{')).toBeNull();
  });
});
