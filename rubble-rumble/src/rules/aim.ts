import { SEATS, type Seat } from '../protocol/messages';

/**
 * The next seat after `after`, going round the table (6 wraps to 1), that is still in the round and
 * is not `self`. Null when nobody else is in the round.
 *
 * One rule for every aim change: the first aim is the seat after your own, Tab moves on from the
 * current aim, and when the aimed player is knocked out the aim moves on from their seat.
 */
export function nextAim(inRound: readonly Seat[], after: Seat, self: Seat): Seat | null {
  const start = SEATS.indexOf(after);
  for (let step = 1; step <= SEATS.length; step++) {
    const seat = SEATS[(start + step) % SEATS.length];
    if (seat !== undefined && seat !== self && inRound.includes(seat)) {
      return seat;
    }
  }
  return null;
}
