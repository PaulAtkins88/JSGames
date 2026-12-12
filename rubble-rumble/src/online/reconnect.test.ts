import { describe, expect, it } from 'vitest';
import { IN_ROUND_GRACE_MS, PROTOCOL_VERSION, REPLACED_CLOSE_CODE, clientMessageSchema } from '../protocol/messages';
import { RECONNECT_DELAYS_MS, afterClose, rejoinMessage } from './reconnect';

describe('RECONNECT_DELAYS_MS', () => {
  it('backs off and fits inside the in-round grace', () => {
    const sorted = [...RECONNECT_DELAYS_MS].sort((a, b) => a - b);
    expect(RECONNECT_DELAYS_MS).toEqual(sorted);
    expect(RECONNECT_DELAYS_MS.reduce((sum, delay) => sum + delay, 0)).toBeLessThan(IN_ROUND_GRACE_MS);
  });
});

describe('afterClose', () => {
  it('retries after the first delay for an ordinary drop', () => {
    expect(afterClose(1006, true, 0)).toEqual({ kind: 'retry', delayMs: RECONNECT_DELAYS_MS[0] });
  });

  it('backs off with each failed attempt', () => {
    RECONNECT_DELAYS_MS.forEach((delayMs, failed) => {
      expect(afterClose(1006, true, failed)).toEqual({ kind: 'retry', delayMs });
    });
  });

  it('gives up once the attempts are used', () => {
    expect(afterClose(1006, true, RECONNECT_DELAYS_MS.length)).toEqual({ kind: 'lost', reason: 'gaveUp' });
  });

  it('never rejoins after another connection took the seat', () => {
    expect(afterClose(REPLACED_CLOSE_CODE, true, 0)).toEqual({ kind: 'lost', reason: 'replaced' });
  });

  it('does not retry without a seat to take back', () => {
    expect(afterClose(1006, false, 0)).toEqual({ kind: 'lost', reason: 'unreachable' });
  });
});

describe('rejoinMessage', () => {
  it('is a valid rejoinRoom for the current protocol', () => {
    const message = rejoinMessage('AB23', 'abcdefghijklmnopqrstuv');
    expect(message.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(clientMessageSchema.safeParse(message).success).toBe(true);
  });
});
