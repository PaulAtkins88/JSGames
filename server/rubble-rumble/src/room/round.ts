import type { BoardEffect, LockRejection, Seat } from '../../../../rubble-rumble/src/protocol/messages';
import { nextAim } from '../../../../rubble-rumble/src/rules/aim';
import { pieceAt } from '../../../../rubble-rumble/src/rules/bag';
import { applyEffects } from '../../../../rubble-rumble/src/rules/effects';
import type { AttackCharge, LandingCharge } from '../../../../rubble-rumble/src/rules/charges';
import {
  createBoard,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type Board,
  type ChargeKind,
} from '../../../../rubble-rumble/src/rules/cells';
import {
  FIRED_AT,
  MAX_INCOMING_CHARGES,
  addToBank,
  chargesEarned,
  cycleBank,
  drawChargePlacements,
  worksWhenFired,
} from '../../../../rubble-rumble/src/rules/charges';
import { shieldIncoming } from '../../../../rubble-rumble/src/rules/defence';
import { applyEcho, leechBanks } from '../../../../rubble-rumble/src/rules/tactics';
import { lockAndClear } from '../../../../rubble-rumble/src/rules/lock';
import { checkPlacement, type Placement } from '../../../../rubble-rumble/src/rules/placement';
import { addIncoming, attackRows, cancelIncoming } from '../../../../rubble-rumble/src/rules/rubble';
import { dropIntervalMs } from '../../../../rubble-rumble/src/playerRound';
import { landingPiece, spawnPiece } from '../../../../src/shared/blocks/piece';
import type { Rotation } from '../../../../src/shared/blocks/tetrominoes';

/**
 * The least time between a piece spawning on the server and its lock: quicker than any player's
 * hard drop once the reply has crossed the network and back.
 */
export const MIN_PIECE_MS = 120;
/**
 * Time on top of a whole fall under gravity before the server locks a piece itself: room for the
 * network and for the page's lock delay.
 */
export const LOCK_GRACE_MS = 3000;

/** One player still in a round: the server's own copy of their board and which piece they lock next. */
export interface RoundPlayer {
  readonly seat: Seat;
  readonly board: Board;
  readonly nextPieceIndex: number;
  /** Who this player's line-clear attacks go to. Null only when nobody else is in the round. */
  readonly aim: Seat | null;
  /** Rubble rows waiting to land on this player at their next lock. */
  readonly incoming: number;
  /**
   * Spike and Tilt charges fired at this player and their own Sweep and Settle, in the order they
   * were fired. They land at their next lock.
   */
  readonly incomingCharges: readonly LandingCharge[];
  /** Charges banked from cleared rows, front charge first. */
  readonly bank: readonly ChargeKind[];
  /** Lines cleared towards the player's next charge on their stack. */
  readonly linesTowardCharge: number;
  /** An Echo is ready: the player's next line-clear attack is doubled. */
  readonly echo: boolean;
  /**
   * Every line cleared this round by the player's own locks, as the page counts them for gravity
   * (`lockAndClear` on each accepted lock), so the lock deadline is never stricter than the page.
   */
  readonly linesCleared: number;
  /** When the piece at `nextPieceIndex` spawned on the server, in epoch milliseconds. */
  readonly spawnedAt: number;
}

/**
 * One round (CONTEXT.md): the piece sequence comes from `seed`, and `players` holds only those still
 * in it. A player who is knocked out, or who leaves the room, is taken out.
 */
export interface Round {
  readonly seed: number;
  /** When the countdown ends and piece 0 spawns, in epoch milliseconds. No lock is taken before it. */
  readonly startsAt: number;
  readonly players: readonly RoundPlayer[];
}

export type RoundLockOutcome =
  /** The seat is not in the round (knocked out, or never in it). The caller ignores the message. */
  | { readonly type: 'notInRound' }
  /** The server's board is unchanged; `pieceIndex` is the piece it expects next. */
  | {
      readonly type: 'rejected';
      readonly reason: LockRejection;
      readonly pieceIndex: number;
      readonly board: Board;
    }
  | {
      readonly type: 'accepted';
      readonly round: Round;
      /** The piece that was locked. */
      readonly pieceIndex: number;
      readonly linesCleared: number;
      /** The player's board after the lock, the line clear and any rubble that landed. */
      readonly board: Board;
      /** What the server did to the board after the lock, in order. */
      readonly effects: readonly BoardEffect[];
      readonly knockedOut: boolean;
    };

/**
 * A round with every given seat on an empty board, about to lock piece 0, each aiming at the seat
 * after their own. Piece 0 spawns for everyone at `startsAt`, when the countdown ends.
 */
export const newRound = (seed: number, seats: readonly Seat[], startsAt: number): Round => ({
  seed,
  startsAt,
  players: seats.map((seat) => ({
    seat,
    board: createBoard(),
    nextPieceIndex: 0,
    aim: nextAim(seats, seat, seat),
    incoming: 0,
    incomingCharges: [],
    bank: [],
    linesTowardCharge: 0,
    echo: false,
    linesCleared: 0,
    spawnedAt: startsAt,
  })),
});

/**
 * When the server locks the player's piece itself: a whole fall from above the board at the page's
 * gravity for their lines, plus `LOCK_GRACE_MS`.
 */
export const lockDeadline = (player: RoundPlayer): number =>
  player.spawnedAt + (BOARD_HEIGHT + 2) * dropIntervalMs(player.linesCleared) + LOCK_GRACE_MS;

/**
 * The player's piece spawns again at the top, as the page does when it rejoins: its time floor and
 * lock deadline start again from `now` (or from the end of the countdown, if that is later). The
 * same round comes back for a seat that is not in it.
 */
export function respawn(round: Round, seat: Seat, now: number): Round {
  const spawnedAt = Math.max(now, round.startsAt);
  return {
    ...round,
    players: round.players.map((player) => (player.seat === seat ? { ...player, spawnedAt } : player)),
  };
}

export const isInRound = (round: Round, seat: Seat): boolean => round.players.some((player) => player.seat === seat);

/** Takes a player out. Whoever aimed at them moves on to the next seat still in the round. */
export function removeFromRound(round: Round, seat: Seat): Round {
  const remaining = round.players.filter((player) => player.seat !== seat);
  const seats = remaining.map((player) => player.seat);
  return {
    ...round,
    players: remaining.map((player) =>
      player.aim === seat ? { ...player, aim: nextAim(seats, seat, player.seat) } : player,
    ),
  };
}

/** Aims `seat` at `target`. The same round comes back when nothing changes: either seat is out, or it is their own. */
export function setAim(round: Round, seat: Seat, target: Seat): Round {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined || target === seat || !isInRound(round, target) || player.aim === target) {
    return round;
  }
  return {
    ...round,
    players: round.players.map((candidate) => (candidate === player ? { ...player, aim: target } : candidate)),
  };
}

/**
 * The effects that land the player's waiting incoming: their own Sweeps and Settles first, so help
 * they fired lands before the attacks; then the rubble rows; then each Spike and Tilt. Each group
 * keeps the order it was fired in.
 */
function landingEffects(
  incoming: number,
  charges: readonly LandingCharge[],
  drawBelow: (bound: number) => number,
): readonly BoardEffect[] {
  const rows: readonly BoardEffect[] =
    incoming > 0
      ? [{ kind: 'rubbleRows', gapColumns: Array.from({ length: incoming }, () => drawBelow(BOARD_WIDTH)) }]
      : [];
  const landing = (charge: LandingCharge): BoardEffect => {
    switch (charge) {
      case 'spike':
        return { kind: 'spike', column: drawBelow(BOARD_WIDTH) };
      case 'tilt':
        return { kind: 'tilt', direction: drawBelow(2) === 0 ? -1 : 1 };
      case 'sweep':
        return { kind: 'sweep' };
      case 'settle':
        return { kind: 'settle' };
    }
  };
  const ownHelp = charges.filter((charge) => FIRED_AT[charge] === 'self').map(landing);
  const attacks = charges.filter((charge) => FIRED_AT[charge] === 'aim').map(landing);
  return [...ownHelp, ...rows, ...attacks];
}

/**
 * One lock from `seat` at `now`: refused as `tooSoon` during the countdown or within `MIN_PIECE_MS`
 * of the piece spawning, and otherwise as `placeForSeat`.
 */
export function lockForSeat(
  round: Round,
  seat: Seat,
  placement: Placement,
  drawBelow: (bound: number) => number,
  now: number,
): RoundLockOutcome {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined) {
    return { type: 'notInRound' };
  }
  if (now < round.startsAt || now < player.spawnedAt + MIN_PIECE_MS) {
    return { type: 'rejected', reason: 'tooSoon', pieceIndex: player.nextPieceIndex, board: player.board };
  }
  return placeForSeat(round, seat, placement, drawBelow, now);
}

/** A placement the server made itself, so its rotation is known to be a real one. */
export interface ForcedPlacement extends Placement {
  readonly rotation: Rotation;
}

/**
 * The placement the server locks when a player's deadline passes: their piece hard-dropped from
 * where it spawns. Null for a seat not in the round, or a piece with no room to spawn (which a
 * player still in the round never has).
 */
export function forcedPlacement(round: Round, seat: Seat): ForcedPlacement | null {
  const player = round.players.find((candidate) => candidate.seat === seat);
  const spawned = player && spawnPiece(player.board, pieceAt(round.seed, player.nextPieceIndex));
  if (!player || !spawned) {
    return null;
  }
  const { rotation, row, col } = landingPiece(player.board, spawned);
  return { pieceIndex: player.nextPieceIndex, rotation, row, col };
}

/**
 * Checks one lock from `seat` with the shared placement rules and, when it passes, locks it. Then,
 * in order: the cleared rows' charges go to the bank; a ready Echo doubles the line-clear attack,
 * which then cancels the locker's own incoming rows and sends the rest to their aim; charges earned
 * go on the stack; the locker's remaining incoming lands (`landingEffects`). Every random choice
 * comes from `drawBelow` (a whole number from 0 up to, but not including, its argument). The next
 * piece spawns at `now`. A player whose next piece has no room to spawn, or whose board overflows,
 * is knocked out and leaves `round.players`.
 */
export function placeForSeat(
  round: Round,
  seat: Seat,
  placement: Placement,
  drawBelow: (bound: number) => number,
  now: number,
): RoundLockOutcome {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined) {
    return { type: 'notInRound' };
  }
  const { nextPieceIndex } = player;
  const checked = checkPlacement(player.board, round.seed, nextPieceIndex, placement);
  if (!checked.ok) {
    return { type: 'rejected', reason: checked.reason, pieceIndex: nextPieceIndex, board: player.board };
  }
  const locked = lockAndClear(player.board, checked.piece);
  const echoed = applyEcho(attackRows(locked.linesCleared), player.echo);
  const { incoming, sent } = cancelIncoming(echoed.attack, player.incoming);
  const earned = chargesEarned(player.linesTowardCharge, locked.linesCleared);
  const placed = drawChargePlacements(locked.board, earned.charges, drawBelow);
  const effects: readonly BoardEffect[] = [
    ...(placed.length > 0 ? [{ kind: 'chargesPlaced' as const, charges: placed }] : []),
    ...landingEffects(incoming, player.incomingCharges, drawBelow),
  ];
  const { board, overflowed } = applyEffects(locked.board, effects);
  const updated: RoundPlayer = {
    ...player,
    board,
    nextPieceIndex: nextPieceIndex + 1,
    incoming: 0,
    incomingCharges: [],
    bank: addToBank(player.bank, locked.banked),
    linesTowardCharge: earned.towardNext,
    echo: echoed.ready,
    linesCleared: player.linesCleared + locked.linesCleared,
    spawnedAt: now,
  };
  const knockedOut = overflowed || spawnPiece(board, pieceAt(round.seed, nextPieceIndex + 1)) === null;
  const players = round.players.map((candidate) => {
    if (candidate === player) {
      return updated;
    }
    return sent > 0 && candidate.seat === player.aim
      ? { ...candidate, incoming: addIncoming(candidate.incoming, sent) }
      : candidate;
  });
  const next: Round = knockedOut ? removeFromRound({ ...round, players }, seat) : { ...round, players };
  return {
    type: 'accepted',
    round: next,
    pieceIndex: nextPieceIndex,
    linesCleared: locked.linesCleared,
    board,
    effects,
    knockedOut,
  };
}

/** Adds a landing charge to a player's waiting list, behind those already there. Past the cap it is lost. */
const withWaiting = (player: RoundPlayer, charge: LandingCharge): RoundPlayer => ({
  ...player,
  incomingCharges: [...player.incomingCharges, charge].slice(0, MAX_INCOMING_CHARGES),
});

/** Where a fired attack charge waits: Rubble as an incoming row, Spike and Tilt in the waiting charges (extras past the cap are lost). */
function landOn(target: RoundPlayer, charge: AttackCharge): RoundPlayer {
  switch (charge) {
    case 'rubble':
      return { ...target, incoming: addIncoming(target.incoming, 1) };
    case 'spike':
    case 'tilt':
      return withWaiting(target, charge);
  }
}

/** The player `player` aims at, or undefined when there is none. */
const aimOf = (round: Round, player: RoundPlayer): RoundPlayer | undefined =>
  round.players.find((candidate) => candidate.seat === player.aim);

/** The round with each player in `replacements` swapped for what it maps to. */
const replacePlayers = (round: Round, replacements: ReadonlyMap<RoundPlayer, RoundPlayer>): Round => ({
  ...round,
  players: round.players.map((candidate) => replacements.get(candidate) ?? candidate),
});

/**
 * Fires the front charge of `seat`'s bank. A charge fired the right way leaves the bank, even when
 * it ends up doing nothing (a Shield with nothing waiting, an Echo already ready, a Sweep or Settle
 * past the cap of waiting charges). A Leech is the exception: see `leechFindsNothing`.
 *
 * - Rubble, Spike and Tilt wait on the aim's incoming until their next lock.
 * - Leech moves the front charge of the aim's bank to the back of the firer's, at once.
 * - Echo makes the firer's next line-clear attack double.
 * - Sweep and Settle wait on the firer's own incoming and land at their next lock.
 * - Shield clears the firer's incoming rows and waiting Spikes and Tilts, at once. Their own waiting
 *   Sweeps and Settles stay.
 *
 * The same round comes back when nothing changes: the seat is out, the bank is empty, the charge
 * does nothing fired that way (`worksWhenFired`), it needs an aim and there is none, or it is a
 * Leech that finds nothing.
 */
export function fireCharge(round: Round, seat: Seat, at: 'aim' | 'self'): Round {
  const player = round.players.find((candidate) => candidate.seat === seat);
  const charge = player?.bank[0];
  if (player === undefined || charge === undefined || !worksWhenFired(charge, at)) {
    return round;
  }
  const spent: RoundPlayer = { ...player, bank: player.bank.slice(1) };
  switch (charge) {
    case 'rubble':
    case 'spike':
    case 'tilt': {
      const target = aimOf(round, player);
      if (target === undefined) {
        return round;
      }
      return replacePlayers(
        round,
        new Map([
          [player, spent],
          [target, landOn(target, charge)],
        ]),
      );
    }
    case 'leech': {
      const target = aimOf(round, player);
      if (target === undefined || target.bank.length === 0) {
        return round;
      }
      const banks = leechBanks(target.bank, spent.bank);
      return replacePlayers(
        round,
        new Map([
          [player, { ...spent, bank: banks.firer }],
          [target, { ...target, bank: banks.target }],
        ]),
      );
    }
    case 'echo':
      return replacePlayers(round, new Map([[player, { ...spent, echo: true }]]));
    case 'sweep':
    case 'settle':
      return replacePlayers(round, new Map([[player, withWaiting(spent, charge)]]));
    case 'shield':
      return replacePlayers(
        round,
        new Map([[player, { ...spent, incoming: 0, incomingCharges: shieldIncoming(spent.incomingCharges) }]]),
      );
  }
}

/**
 * True when `seat` fires a Leech at an aim whose bank is empty. The Leech stays in the firer's bank,
 * because the firer cannot see the other banks, so the room server tells them why (`leechMissed`).
 */
export function leechFindsNothing(round: Round, seat: Seat, at: 'aim' | 'self'): boolean {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined || player.bank[0] !== 'leech' || at !== 'aim') {
    return false;
  }
  return aimOf(round, player)?.bank.length === 0;
}

/** Moves the front charge of `seat`'s bank to the back. The same round comes back when nothing changes. */
export function cycleBankInRound(round: Round, seat: Seat): Round {
  const player = round.players.find((candidate) => candidate.seat === seat);
  if (player === undefined) {
    return round;
  }
  const bank = cycleBank(player.bank);
  if (bank === player.bank) {
    return round;
  }
  return {
    ...round,
    players: round.players.map((candidate) => (candidate === player ? { ...player, bank } : candidate)),
  };
}
