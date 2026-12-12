/**
 * The per-socket limits, pure so they can be tested without sockets or timers: the message rate,
 * the first-message deadline and the heartbeat. `RoomObject` keeps each socket's numbers in its
 * attachment and carries out what these decide.
 */

/** Messages a second one socket may send, on average. */
export const MESSAGES_PER_SECOND = 10;
/** Messages one socket may send at once before the rate applies. */
export const MESSAGE_BURST = 20;
/** A socket that has not sent its first message by then is closed. */
export const FIRST_MESSAGE_MS = 5000;
/**
 * A socket with no ping and no message for this long is dead, and closed. A minute and a half, because
 * browsers may run a hidden tab's timers only once a minute, which can hold a 20 s ping back that long.
 */
export const SILENT_SOCKET_MS = 90_000;
/** The heartbeat sweep looks for dead sockets at most this often. */
export const HEARTBEAT_SWEEP_MS = 60_000;

/** A token bucket: `tokens` as they were at `at` (epoch milliseconds). Plain data, so it fits in an attachment. */
export interface TokenBucket {
  readonly tokens: number;
  readonly at: number;
}

/** A full bucket at `now`, for a new socket. */
export const fullBucket = (now: number): TokenBucket => ({ tokens: MESSAGE_BURST, at: now });

/**
 * Takes one token at `now` for a message: the bucket after it, or null when the socket is over the
 * rate. Tokens refill at `MESSAGES_PER_SECOND` up to `MESSAGE_BURST`.
 */
export function takeToken(bucket: TokenBucket, now: number): TokenBucket | null {
  const elapsed = Math.max(0, now - bucket.at);
  const tokens = Math.min(MESSAGE_BURST, bucket.tokens + (elapsed * MESSAGES_PER_SECOND) / 1000);
  return tokens < 1 ? null : { tokens: tokens - 1, at: now };
}

/** What the limits know about one open socket. */
export interface SocketTimes {
  /** When the socket was accepted. */
  readonly openedAt: number;
  /** When its last message arrived, or null before the first. */
  readonly lastMessageAt: number | null;
  /** When the server last answered its ping without waking, or null if it never has. */
  readonly lastPongAt: number | null;
}

/** When a socket that has sent nothing yet must have sent its first message; null once it has. */
export const firstMessageDeadline = (socket: Pick<SocketTimes, 'openedAt' | 'lastMessageAt'>): number | null =>
  socket.lastMessageAt === null ? socket.openedAt + FIRST_MESSAGE_MS : null;

/**
 * Why a socket should be closed at `now`, or null when it may stay: it never sent a first message
 * in time, or nothing (no message, no ping) has come from it for `SILENT_SOCKET_MS`.
 */
export function overdueReason(socket: SocketTimes, now: number): 'noFirstMessage' | 'silent' | null {
  const first = firstMessageDeadline(socket);
  if (first !== null && now >= first) {
    return 'noFirstMessage';
  }
  const lastHeard = Math.max(socket.openedAt, socket.lastMessageAt ?? 0, socket.lastPongAt ?? 0);
  return now - lastHeard >= SILENT_SOCKET_MS ? 'silent' : null;
}

/** 16 random bytes as a reconnect token: base64url without padding, 22 characters. */
export function tokenFromBytes(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
