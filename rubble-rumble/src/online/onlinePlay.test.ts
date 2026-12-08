import { describe, expect, it } from 'vitest';
import { CLOSING_ERROR_CODES, ERROR_CODES, type PlayerSummary, type Seat } from '../protocol/messages';
import { pieceAt } from '../rules/bag';
import { applyAction, fallingPiece, ghostPiece, startRound } from '../playerRound';
import {
  afterLockAccepted,
  applyRoomVerdict,
  isClosingError,
  isInRound,
  lockMessage,
  opponentsInRound,
} from './onlinePlay';

const SEED = 4242;

const player = (seat: Seat, inRound: boolean): PlayerSummary => ({
  seat,
  name: `P${seat}`,
  ready: false,
  tally: 0,
  inRound,
});

describe('isClosingError', () => {
  it('closes only on the closing codes', () => {
    for (const code of ERROR_CODES) {
      expect(isClosingError(code)).toBe(CLOSING_ERROR_CODES.some((closing) => closing === code));
    }
    expect(isClosingError('notHost')).toBe(false);
    expect(isClosingError('cannotStart')).toBe(false);
  });
});

describe('lockMessage', () => {
  it('describes the locked piece', () => {
    const round = startRound(SEED);
    const landed = ghostPiece(round);
    const message = lockMessage(applyAction(round, 'hardDrop'));
    expect(message).toEqual({
      type: 'lock',
      pieceIndex: 0,
      rotation: landed?.rotation,
      row: landed?.row,
      col: landed?.col,
    });
  });

  it('is null while a piece falls or once knocked out', () => {
    const round = startRound(SEED);
    expect(lockMessage(round)).toBeNull();
    expect(lockMessage({ ...round, state: { kind: 'knockedOut' } })).toBeNull();
  });
});

describe('afterLockAccepted', () => {
  it('spawns the next piece for a reply to the locked piece', () => {
    const next = afterLockAccepted(applyAction(startRound(SEED), 'hardDrop'), 0);
    expect(next.pieceIndex).toBe(1);
    expect(fallingPiece(next)?.name).toBe(pieceAt(SEED, 1));
  });

  it('ignores a reply for another piece, or when nothing is locked', () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    expect(afterLockAccepted(locked, 3)).toBe(locked);
    const falling = startRound(SEED);
    expect(afterLockAccepted(falling, 0)).toBe(falling);
  });
});

describe('applyRoomVerdict', () => {
  it('knocks the player out when the room says they are out', () => {
    expect(applyRoomVerdict(startRound(SEED), false).state).toEqual({ kind: 'knockedOut' });
  });

  it('changes nothing while the room says they are in, or once they are out', () => {
    const round = startRound(SEED);
    expect(applyRoomVerdict(round, true)).toBe(round);
    const out = applyRoomVerdict(round, false);
    expect(applyRoomVerdict(out, false)).toBe(out);
  });
});

describe('opponentsInRound and isInRound', () => {
  const players = [player(1, true), player(2, true), player(3, false), player(4, true)];

  it('lists the others still in the round', () => {
    expect(opponentsInRound(players, 2).map((p) => p.seat)).toEqual([1, 4]);
    expect(opponentsInRound(players, null).map((p) => p.seat)).toEqual([1, 2, 4]);
  });

  it('says whether a seat is in the round', () => {
    expect(isInRound(players, 1)).toBe(true);
    expect(isInRound(players, 3)).toBe(false);
    expect(isInRound(players, 6)).toBe(false);
    expect(isInRound(players, null)).toBe(false);
  });
});
