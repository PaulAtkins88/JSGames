import type { PlayerSummary, Seat } from '../protocol/messages';
import type { ChargeKind } from '../rules/cells';
import { BANK_SIZE, FIRED_AT, LANDING_CHARGES, type LandingCharge } from '../rules/charges';

/** The words the board shows during and after a round. */

export const KNOCKED_OUT_HEADING = 'Knocked out';
export const WATCHING_TEXT = 'Watching the others';
export const NEXT_ROUND_TEXT = 'Press Ready in the room for the next round.';
export const RESYNC_TEXT = 'Your board was out of step with the room, so it snapped back.';
export const GO_TEXT = 'Go!';
/** The status for a player who joined, or came back after being knocked out, while a round is on. */
export const WATCHING_JOIN_TEXT = 'Watching: you join the next round.';
/** The status for a player whose connection dropped during a round. */
export const RECONNECTING_ROUND_TEXT = 'Reconnecting...';

/** The countdown before a round: "3", "2", "1", then "Go!". */
export const countdownLabel = (remainingMs: number): string =>
  remainingMs > 0 ? String(Math.ceil(remainingMs / 1000)) : GO_TEXT;

/** "You win the round!", "Sam wins the round" or "Nobody wins the round". */
export function roundOverHeading(winner: Seat | null, mySeat: Seat | null, players: readonly PlayerSummary[]): string {
  if (winner === null) {
    return 'Nobody wins the round';
  }
  if (winner === mySeat) {
    return 'You win the round!';
  }
  const name = players.find((player) => player.seat === winner)?.name ?? `Seat ${winner}`;
  return `${name} wins the round`;
}

/** The heading when the round ended without a `roundOver` reaching us (a room that is back in the lobby). */
export const ROUND_ENDED_HEADING = 'The round is over';

/** The text alternative for a mini board. */
export function miniBoardLabel(name: string, out: boolean, away = false): string {
  const state = out ? ', out' : away ? ', reconnecting' : '';
  return `${name}'s board${state}`;
}

export const AIM_TAG = 'Aim';

/** The accessible name of a mini board's button: the button hides its canvas's label, so it says when they are out. */
export const AWAY_TAG = 'Reconnecting';

export const aimButtonLabel = (name: string, out: boolean): string => (out ? `${name} is out` : `Aim at ${name}`);

const CHARGE_NAMES: Readonly<Record<ChargeKind, string>> = {
  rubble: 'Rubble',
  spike: 'Spike',
  tilt: 'Tilt',
  leech: 'Leech',
  echo: 'Echo',
  sweep: 'Sweep',
  settle: 'Settle',
  shield: 'Shield',
};

export const chargeName = (charge: ChargeKind): string => CHARGE_NAMES[charge];

export const EMPTY_BANK_TEXT = 'Your bank is empty.';

/** Shown in the bank panel while this player's Echo is ready. */
export const ECHO_READY_TEXT = 'Echo ready: your next attack is doubled';

/** Why a Leech stayed in the bank: the aim had nothing to take. */
export const LEECH_MISSED_TEXT = 'Their bank is empty. Your Leech stays in your bank.';

/** Why a front charge was not fired: it works only the other way (`FIRED_AT`). */
export const wrongWayText = (charge: ChargeKind): string =>
  FIRED_AT[charge] === 'aim'
    ? `${chargeName(charge)} only works on an opponent.`
    : `${chargeName(charge)} only works on yourself.`;

/** The bank as words, front first: "Bank: Spike, Rubble. 3 empty.", "Bank: empty." or "Bank: A, B, C, D, E. Full.". */
export function bankText(bank: readonly ChargeKind[]): string {
  if (bank.length === 0) {
    return 'Bank: empty.';
  }
  const names = bank.map(chargeName).join(', ');
  const free = BANK_SIZE - bank.length;
  return `Bank: ${names}. ${free === 0 ? 'Full.' : `${free} empty.`}`;
}

const countText = (count: number, name: string): string => `${count} ${name}${count === 1 ? '' : 's'}`;

/**
 * The meter's value as words: "No rubble incoming", "3 rows of rubble incoming", or with waiting
 * charges "3 rows of rubble, 2 Spikes, 1 Tilt, 1 Sweep, 1 Settle incoming" (always in that order).
 */
export function incomingText(rows: number, charges: readonly LandingCharge[] = []): string {
  const parts = [
    rows > 0 ? `${rows} ${rows === 1 ? 'row' : 'rows'} of rubble` : null,
    ...LANDING_CHARGES.map((kind) => {
      const count = charges.filter((charge) => charge === kind).length;
      return count > 0 ? countText(count, chargeName(kind)) : null;
    }),
  ].filter((part) => part !== null);
  return parts.length === 0 ? 'No rubble incoming' : `${parts.join(', ')} incoming`;
}
