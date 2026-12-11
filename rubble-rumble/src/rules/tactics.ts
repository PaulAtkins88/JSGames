import type { ChargeKind } from './cells';
import { addToBank } from './charges';

export interface LeechedBanks {
  /** The bank of the player the Leech was fired at, without its front charge. */
  readonly target: readonly ChargeKind[];
  /** The bank of the player who fired it, with the stolen charge at the back. */
  readonly firer: readonly ChargeKind[];
}

/**
 * A Leech: the front charge of the target's bank moves to the back of the firer's. `firerBank` is
 * the firer's bank after the Leech itself has left it, so there is always room. An empty target
 * bank changes nothing.
 */
export function leechBanks(targetBank: readonly ChargeKind[], firerBank: readonly ChargeKind[]): LeechedBanks {
  const [stolen, ...target] = targetBank;
  return stolen === undefined
    ? { target: targetBank, firer: firerBank }
    : { target, firer: addToBank(firerBank, [stolen]) };
}

export interface EchoedAttack {
  /** The attack rows after Echo, before they cancel the player's own incoming. */
  readonly attack: number;
  /** Whether Echo is still ready. */
  readonly ready: boolean;
}

/**
 * An Echo that is ready doubles the next line-clear attack. A lock that makes no attack (0 or 1
 * lines) leaves Echo ready; one that does uses it up, even when all of it goes to cancelling
 * the player's own incoming rows.
 */
export const applyEcho = (attack: number, ready: boolean): EchoedAttack =>
  ready && attack > 0 ? { attack: attack * 2, ready: false } : { attack, ready };
