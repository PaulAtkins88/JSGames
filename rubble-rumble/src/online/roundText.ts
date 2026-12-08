import type { PlayerSummary, Seat } from '../protocol/messages';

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

/** The meter's value as words: "No rubble incoming", "1 row of rubble incoming", "3 rows of rubble incoming". */
export const incomingText = (rows: number): string =>
  rows === 0 ? 'No rubble incoming' : `${rows} ${rows === 1 ? 'row' : 'rows'} of rubble incoming`;
