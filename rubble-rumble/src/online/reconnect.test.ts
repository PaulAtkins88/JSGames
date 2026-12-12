import { describe, expect, it } from 'vitest';
import { IN_ROUND_GRACE_MS, PROTOCOL_VERSION, REPLACED_CLOSE_CODE, clientMessageSchema } from '../protocol/messages';
import {
  RECONNECT_DELAYS_MS,
  afterClose,
  endsSession,
  freesSeatOnError,
  rejoinMessage,
  rejoinsAfterError,
} from './reconnect';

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

describe('rejoinsAfterError', () => {
  it('rejoins after rateLimited when there is a seat to take back, and only then', () => {
    expect(rejoinsAfterError('rateLimited', true)).toBe(true);
    expect(rejoinsAfterError('rateLimited', false)).toBe(false);
    expect(rejoinsAfterError('invalidMessage', true)).toBe(false);
  });

  it('treats the close after it as a drop, so the attempt cap still applies', () => {
    expect(afterClose(1008, true, 0)).toEqual({ kind: 'retry', delayMs: RECONNECT_DELAYS_MS[0] });
    expect(afterClose(1008, true, RECONNECT_DELAYS_MS.length)).toEqual({ kind: 'lost', reason: 'gaveUp' });
  });
});

describe('endsSession', () => {
  it('ends on a closing error, except rateLimited with a seat to take back', () => {
    expect(endsSession('invalidMessage', true)).toBe(true);
    expect(endsSession('roomNotFound', false)).toBe(true);
    expect(endsSession('rateLimited', false)).toBe(true);
    expect(endsSession('rateLimited', true)).toBe(false);
  });

  it('does not end on an error that leaves the player in the room', () => {
    expect(endsSession('notHost', true)).toBe(false);
  });
});

describe('freesSeatOnError', () => {
  it('frees a held seat when the session ends on an error', () => {
    expect(freesSeatOnError('invalidMessage', true, true)).toBe(true);
  });

  it('has nothing to free before a welcome', () => {
    expect(freesSeatOnError('invalidMessage', false, false)).toBe(false);
  });

  it('keeps the seat on rateLimited, which rejoins instead', () => {
    expect(freesSeatOnError('rateLimited', true, true)).toBe(false);
  });

  it('keeps the seat on an error that does not end the session', () => {
    expect(freesSeatOnError('notHost', true, true)).toBe(false);
  });
});

describe('rejoinMessage', () => {
  it('is a valid rejoinRoom for the current protocol', () => {
    const message = rejoinMessage('AB23', 'abcdefghijklmnopqrstuv');
    expect(message.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(clientMessageSchema.safeParse(message).success).toBe(true);
  });
});
