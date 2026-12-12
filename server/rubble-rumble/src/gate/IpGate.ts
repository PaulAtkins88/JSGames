import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../worker';
import { admit, type GateIntent, type GateState } from './admit';
import { noFailedJoins, recordFailedJoin } from './failedJoins';

export type { GateIntent } from './admit';

/**
 * One per client IP (`env.GATES.getByName(ip)`). It rate limits upgrades to the room routes.
 *
 * The state is in memory only, on purpose: it keeps the Free plan cheap (no storage writes), and
 * when the object is evicted the IP simply gets a fresh budget, which costs an attacker nothing
 * they would not get from another IP. The rules are the pure functions beside this file.
 */
export class IpGate extends DurableObject<Env> {
  private state: GateState = { connections: null, failedJoins: noFailedJoins };

  /** True when this upgrade may go on. Takes a connection token; a join also needs unspent failed joins. */
  admit(intent: GateIntent): boolean {
    const result = admit(this.state, intent, Date.now());
    this.state = result.state;
    return result.admitted;
  }

  /** A join this IP made reached no room. */
  recordFailedJoin(): void {
    this.state = { ...this.state, failedJoins: recordFailedJoin(this.state.failedJoins, Date.now()) };
  }
}
