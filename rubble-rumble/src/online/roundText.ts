import type { PlayerSummary, Seat } from '../protocol/messages';
import type { ChargeKind } from '../rules/cells';
import { BANK_SIZE, isAttackCharge, type LandingCharge } from '../rules/charges';

/** The words the board shows during and after a round. */

export const KNOCKED_OUT_HEADING = 'Knocked out';
export const WATCHING_TEXT = 'Watching the others';
export const NEXT_ROUND_TEXT = 'Press Ready in the room for the next round.';
export const RESYNC_TEXT = 'Your board was out of step with the room, so it snapped back.';
export const GO_TEXT = 'Go!';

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
export const miniBoardLabel = (name: string, out: boolean): string => `${name}'s board${out ? ', out' : ''}`;

export const AIM_TAG = 'Aim';

/** The accessible name of a mini board's button: the button hides its canvas's label, so it says when they are out. */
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

/** Why a front charge was not fired: it works only the other way. */
export const wrongWayText = (charge: ChargeKind): string =>
  isAttackCharge(charge)
    ? 'Rubble, Spike and Tilt only work on an opponent.'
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
 * Spikes and Tilts "3 rows of rubble, 2 Spikes, 1 Tilt incoming".
 */
export function incomingText(rows: number, charges: readonly LandingCharge[] = []): string {
  const spikes = charges.filter((charge) => charge === 'spike').length;
  const tilts = charges.length - spikes;
  const parts = [
    rows > 0 ? `${rows} ${rows === 1 ? 'row' : 'rows'} of rubble` : null,
    spikes > 0 ? countText(spikes, 'Spike') : null,
    tilts > 0 ? countText(tilts, 'Tilt') : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? 'No rubble incoming' : `${parts.join(', ')} incoming`;
}
