import { isExhausted, type FailedJoins } from './failedJoins';
import { fullBucket, takeToken, type Bucket, type BucketConfig } from './tokenBucket';

/** Upgrades per IP: 10 a minute refill, burst 20. */
export const CONNECTION_BUCKET: BucketConfig = { refillPerMs: 10 / 60_000, burst: 20 };

export type GateIntent = 'create' | 'join';

/** What the gate remembers about one IP. */
export interface GateState {
  /** Null until the IP's first upgrade, when it starts full. */
  readonly connections: Bucket | null;
  readonly failedJoins: FailedJoins;
}

export interface Admission {
  readonly state: GateState;
  readonly admitted: boolean;
}

/**
 * Whether one upgrade may go on at `now`. A join from an IP that has used up its failed joins is
 * refused without taking a connection token; anything else takes one, and goes on if one was left.
 */
export function admit(state: GateState, intent: GateIntent, now: number): Admission {
  if (intent === 'join' && isExhausted(state.failedJoins, now)) {
    return { state, admitted: false };
  }
  const taken = takeToken(state.connections ?? fullBucket(CONNECTION_BUCKET, now), CONNECTION_BUCKET, now);
  return { state: { ...state, connections: taken.bucket }, admitted: taken.granted };
}
