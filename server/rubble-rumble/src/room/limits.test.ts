import { describe, expect, it } from 'vitest';
import { fullBucket, takeToken as takeFrom, type Bucket } from '../gate/tokenBucket';
import {
  FIRST_MESSAGE_MS,
  MESSAGE_BUCKET,
  MESSAGE_BURST,
  SILENT_SOCKET_MS,
  earliest,
  firstMessageDeadline,
  overdueReason,
  tokenFromBytes,
} from './limits';

const T = 1_000_000;

/** The message bucket's take: the bucket after it, or null when the socket is over the rate. */
const takeToken = (bucket: Bucket, now: number): Bucket | null => {
  const taken = takeFrom(bucket, MESSAGE_BUCKET, now);
  return taken.granted ? taken.bucket : null;
};

/** Takes `count` tokens at `now`, one after another; null once the bucket runs dry. */
const takeMany = (bucket: Bucket | null, count: number, now: number): Bucket | null => {
  let current = bucket;
  for (let taken = 0; taken < count && current !== null; taken += 1) {
    current = takeToken(current, now);
  }
  return current;
};

describe('MESSAGE_BUCKET', () => {
  it('lets a burst of 20 through at once, and refuses the 21st', () => {
    const drained = takeMany(fullBucket(MESSAGE_BUCKET, T), MESSAGE_BURST, T);
    expect(drained).not.toBeNull();
    expect(drained && takeToken(drained, T)).toBeNull();
  });

  it('refills at 10 a second', () => {
    const drained = takeMany(fullBucket(MESSAGE_BUCKET, T), MESSAGE_BURST, T);
    expect(drained && takeToken(drained, T + 99)).toBeNull();
    expect(drained && takeToken(drained, T + 100)).not.toBeNull();
    expect(takeMany(drained, 10, T + 1000)).not.toBeNull();
    expect(takeMany(drained, 11, T + 1000)).toBeNull();
  });

  it('never holds more than the burst', () => {
    expect(takeMany(fullBucket(MESSAGE_BUCKET, T), MESSAGE_BURST + 1, T + 60_000)).toBeNull();
  });

  it('sustains 10 a second for as long as it lasts', () => {
    let bucket: Bucket | null = fullBucket(MESSAGE_BUCKET, T);
    for (let tick = 1; tick <= 600 && bucket !== null; tick += 1) {
      bucket = takeToken(bucket, T + tick * 100);
    }
    expect(bucket).not.toBeNull();
  });

  it('does not refill when the clock steps back', () => {
    const drained = takeMany(fullBucket(MESSAGE_BUCKET, T), MESSAGE_BURST, T);
    expect(drained && takeToken(drained, T - 5000)).toBeNull();
  });
});

describe('overdueReason', () => {
  const socket = { openedAt: T, lastMessageAt: null, lastPongAt: null };

  it('closes a socket with no first message after 5 s', () => {
    expect(firstMessageDeadline(socket)).toBe(T + FIRST_MESSAGE_MS);
    expect(overdueReason(socket, T + FIRST_MESSAGE_MS - 1)).toBeNull();
    expect(overdueReason(socket, T + FIRST_MESSAGE_MS)).toBe('noFirstMessage');
  });

  it('has no first-message deadline once a message has come', () => {
    expect(firstMessageDeadline({ openedAt: T, lastMessageAt: T + 1 })).toBeNull();
    expect(overdueReason({ ...socket, lastMessageAt: T + 1 }, T + FIRST_MESSAGE_MS + 1)).toBeNull();
  });

  it('closes a socket silent for 60 s, counting both its messages and its pings', () => {
    const seated = { openedAt: T, lastMessageAt: T + 1000, lastPongAt: null };
    expect(overdueReason(seated, T + 1000 + SILENT_SOCKET_MS - 1)).toBeNull();
    expect(overdueReason(seated, T + 1000 + SILENT_SOCKET_MS)).toBe('silent');
    const pinging = { ...seated, lastPongAt: T + 50_000 };
    expect(overdueReason(pinging, T + 1000 + SILENT_SOCKET_MS)).toBeNull();
    expect(overdueReason(pinging, T + 50_000 + SILENT_SOCKET_MS)).toBe('silent');
  });
});

describe('earliest', () => {
  it('is the smallest time, ignoring null', () => {
    expect(earliest([null, 30, 10, 20])).toBe(10);
  });

  it('is null when there is no time', () => {
    expect(earliest([])).toBeNull();
    expect(earliest([null, null])).toBeNull();
  });

  it('ignores a time that is not finite, so a bad one can never become the alarm', () => {
    expect(earliest([Number.NaN, 20, Infinity])).toBe(20);
    expect(earliest([Number.NaN, -Infinity])).toBeNull();
  });
});

describe('tokenFromBytes', () => {
  it('writes 16 bytes as 22 base64url characters with no padding', () => {
    const token = tokenFromBytes(new Uint8Array(16).fill(0xff));
    expect(token).toBe('_____________________w');
    expect(tokenFromBytes(new Uint8Array([0xfb, 0xef, ...new Array<number>(14).fill(0)]))).toMatch(
      /^-[-_A-Za-z0-9]{21}$/,
    );
    expect(tokenFromBytes(new Uint8Array(16))).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
