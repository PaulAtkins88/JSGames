import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../worker';
import { isExhausted, noFailedJoins, recordFailedJoin, type FailedJoins } from './failedJoins';
import { fullBucket, takeToken, type Bucket, type BucketConfig } from './tokenBucket';

/** Upgrades per IP: 10 a minute refill, burst 20. */
export const CONNECTION_BUCKET: BucketConfig = { refillPerMs: 10 / 60_000, burst: 20 };

export type GateIntent = 'create' | 'join';

/**
 * One per client IP (`env.GATES.getByName(ip)`). It rate limits upgrades to the room routes.
 *
 * The state is in memory only, on purpose: it keeps the Free plan cheap (no storage writes), and
 * when the object is evicted the IP simply gets a fresh budget, which costs an attacker nothing
 * they would not get from another IP. The rules are the pure functions beside this file.
 */
export class IpGate extends DurableObject<Env> {
  private connections: Bucket | null = null;
  private failedJoins: FailedJoins = noFailedJoins;

  /** True when this upgrade may go on. Takes a connection token; a join also needs unspent failed joins. */
  admit(intent: GateIntent): boolean {
    const now = Date.now();
    if (intent === 'join' && isExhausted(this.failedJoins, now)) {
      return false;
    }
    const taken = takeToken(this.connections ?? fullBucket(CONNECTION_BUCKET, now), CONNECTION_BUCKET, now);
    this.connections = taken.bucket;
    return taken.granted;
  }

  /** A join this IP made reached no room. */
  recordFailedJoin(): void {
    this.failedJoins = recordFailedJoin(this.failedJoins, Date.now());
  }
}
