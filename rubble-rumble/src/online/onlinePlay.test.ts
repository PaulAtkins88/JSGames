import { describe, expect, it } from 'vitest';
import type { PlayerSummary, Seat } from '../protocol/messages';
import { pieceAt } from '../rules/bag';
import { applyAction, fallingPiece, ghostPiece, startRound } from '../playerRound';
import { encodeBoard } from '../protocol/boardRows';
import {
  afterForcedLock,
  afterLockAccepted,
  applyRoomVerdict,
  bankCommand,
  isInRound,
  lockMessage,
  opponentsInRound,
  roundFromSnapshot,
  seatAim,
  tabAim,
} from './onlinePlay';
import { BOARD_HEIGHT, createBoard } from '../rules/cells';
import { chargeName } from './roundText';

const SEED = 4242;

const player = (seat: Seat, inRound: boolean): PlayerSummary => ({
  seat,
  name: `P${seat}`,
  ready: false,
  tally: 0,
  inRound,
  connected: true,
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
    const next = afterLockAccepted(applyAction(startRound(SEED), 'hardDrop'), 0, []);
    expect(next.pieceIndex).toBe(1);
    expect(fallingPiece(next)?.name).toBe(pieceAt(SEED, 1));
  });

  it('lands rubble before the next piece spawns, on the new board', () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    const next = afterLockAccepted(locked, 0, [{ kind: 'rubbleRows', gapColumns: [4] }]);
    expect(next.board[BOARD_HEIGHT - 1]?.[4]).toBeNull();
    expect(next.board[BOARD_HEIGHT - 1]?.[3]).toEqual({ kind: 'rubble' });
    expect(fallingPiece(next)?.name).toBe(pieceAt(SEED, 1));
  });

  it('knocks the player out and spawns nothing when the rubble overflows', () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    const full = createBoard().map((row, r) => (r === 0 ? row.map(() => ({ kind: 'rubble' as const })) : row));
    const next = afterLockAccepted({ ...locked, board: full }, 0, [{ kind: 'rubbleRows', gapColumns: [0] }]);
    expect(next.state).toEqual({ kind: 'knockedOut' });
    expect(next.pieceIndex).toBe(0);
  });

  it('ignores a reply for another piece, or when nothing is locked', () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    expect(afterLockAccepted(locked, 3, [{ kind: 'rubbleRows', gapColumns: [0] }])).toBe(locked);
    const falling = startRound(SEED);
    expect(afterLockAccepted(falling, 0, [])).toBe(falling);
  });
});

describe('afterForcedLock', () => {
  const forced = (round: ReturnType<typeof startRound>, pieceIndex = 0) => {
    const landed = ghostPiece(round);
    if (landed === null) {
      throw new Error('no ghost');
    }
    return {
      type: 'forcedLock' as const,
      pieceIndex,
      rotation: landed.rotation,
      row: landed.row,
      col: landed.col,
      linesCleared: 0,
      effects: [],
    };
  };

  it('locks the server placement and spawns the next piece', () => {
    const round = startRound(SEED);
    const next = afterForcedLock(round, forced(round));
    expect(next.pieceIndex).toBe(1);
    expect(fallingPiece(next)?.name).toBe(pieceAt(SEED, 1));
    // The same board as a hard drop of the piece the page was already falling.
    expect(next.board).toEqual(applyAction(round, 'hardDrop').board);
  });

  it('locks the placement given, not where the page has moved the piece', () => {
    const round = startRound(SEED);
    const moved = applyAction(applyAction(round, 'left'), 'left');
    const next = afterForcedLock(moved, forced(round));
    expect(next.board).toEqual(applyAction(round, 'hardDrop').board);
  });

  it('lands the effects before the next piece', () => {
    const round = startRound(SEED);
    const next = afterForcedLock(round, { ...forced(round), effects: [{ kind: 'rubbleRows', gapColumns: [4] }] });
    expect(next.board[BOARD_HEIGHT - 1]?.[3]).toEqual({ kind: 'rubble' });
    expect(next.board[BOARD_HEIGHT - 1]?.[4]).toBeNull();
  });

  it('changes nothing for another piece, a piece already locked or a knocked-out round', () => {
    const round = startRound(SEED);
    expect(afterForcedLock(round, forced(round, 5))).toBe(round);
    const locked = applyAction(round, 'hardDrop');
    expect(afterForcedLock(locked, forced(round))).toBe(locked);
    const out = { ...round, state: { kind: 'knockedOut' as const } };
    expect(afterForcedLock(out, forced(round))).toBe(out);
  });
});

describe('roundFromSnapshot', () => {
  const board = createBoard().map((cells, r) =>
    r === BOARD_HEIGHT - 1 ? cells.map(() => ({ kind: 'rubble' as const })) : cells,
  );
  const snapshot = (own: ReturnType<typeof ownRound> | null) => ({
    type: 'roundSnapshot' as const,
    seed: SEED,
    startsInMs: 0,
    own,
  });
  const ownRound = () => ({
    pieceIndex: 7,
    linesCleared: 12,
    board: encodeBoard(board),
    bank: [],
    incoming: 0,
    incomingCharges: [],
    echo: false,
    aim: null,
  });

  it('rebuilds the board, the piece index and the line count, with the piece back at the top', () => {
    const round = roundFromSnapshot(snapshot(ownRound()));
    expect(round?.board).toEqual(board);
    expect(round?.pieceIndex).toBe(7);
    expect(round?.linesCleared).toBe(12);
    expect(round?.seed).toBe(SEED);
    expect(round && fallingPiece(round)?.name).toBe(pieceAt(SEED, 7));
    expect(round && fallingPiece(round)?.row).toBe(0);
  });

  it('is null for a player who is not in the round: they watch', () => {
    expect(roundFromSnapshot(snapshot(null))).toBeNull();
  });
});

describe('afterLockAccepted with charges', () => {
  it('places charges, then lands a spike and a tilt, before the next piece', () => {
    const locked = applyAction(startRound(SEED), 'hardDrop');
    const row = BOARD_HEIGHT - 1;
    const stacked = {
      ...locked,
      board: createBoard().map((cells, r) => (r === row ? cells.map(() => ({ kind: 'rubble' as const })) : cells)),
    };
    const next = afterLockAccepted(stacked, 0, [
      { kind: 'chargesPlaced', charges: [{ row, col: 2, charge: 'tilt' }] },
      { kind: 'spike', column: 0 },
      { kind: 'tilt', direction: 1 },
    ]);
    // Tilted one column right: the charge moved from column 2 to 3, and the spike from 0 to 1.
    expect(next.board[row]?.[3]).toEqual({ kind: 'charge', charge: 'tilt' });
    expect(next.board[row - 1]?.[1]).toEqual({ kind: 'rubble' });
    expect(fallingPiece(next)?.name).toBe(pieceAt(SEED, 1));
  });
});

describe('bankCommand', () => {
  it('fires an attack charge at the aim', () => {
    expect(bankCommand(['spike', 'tilt'], { kind: 'fire', at: 'aim' })).toEqual({
      send: { type: 'fireCharge', at: 'aim' },
      text: null,
    });
  });

  it('does not send an attack charge fired on yourself, and says why', () => {
    const decision = bankCommand(['rubble'], { kind: 'fire', at: 'self' });
    expect(decision.send).toBeNull();
    expect(decision.text).toBe('Rubble only works on an opponent.');
  });

  it.each(['rubble', 'spike', 'tilt', 'leech'] as const)('fires %s at the aim, not on yourself', (charge) => {
    expect(bankCommand([charge], { kind: 'fire', at: 'aim' })).toEqual({
      send: { type: 'fireCharge', at: 'aim' },
      text: null,
    });
    expect(bankCommand([charge], { kind: 'fire', at: 'self' })).toEqual({
      send: null,
      text: `${chargeName(charge)} only works on an opponent.`,
    });
  });

  it.each(['echo', 'sweep', 'settle', 'shield'] as const)('fires %s on yourself, not at the aim', (charge) => {
    expect(bankCommand([charge], { kind: 'fire', at: 'self' })).toEqual({
      send: { type: 'fireCharge', at: 'self' },
      text: null,
    });
    expect(bankCommand([charge], { kind: 'fire', at: 'aim' })).toEqual({
      send: null,
      text: `${chargeName(charge)} only works on yourself.`,
    });
  });

  it('does nothing on an empty bank, and says so', () => {
    expect(bankCommand([], { kind: 'fire', at: 'aim' })).toEqual({ send: null, text: 'Your bank is empty.' });
  });

  it('cycles only with two or more charges', () => {
    expect(bankCommand(['spike'], { kind: 'cycle' })).toEqual({ send: null, text: null });
    expect(bankCommand([], { kind: 'cycle' })).toEqual({ send: null, text: null });
    expect(bankCommand(['spike', 'tilt'], { kind: 'cycle' }).send).toEqual({ type: 'cycleBank' });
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

describe('aim helpers', () => {
  const players = [player(1, true), player(2, true), player(3, false), player(4, true)];

  it('tabAim starts after your own seat, then moves on from the current aim, skipping those out', () => {
    expect(tabAim(players, 1, null)).toBe(2);
    expect(tabAim(players, 1, 2)).toBe(4);
    expect(tabAim(players, 1, 4)).toBe(2);
  });

  it('tabAim is null when nobody else is in the round', () => {
    expect(tabAim([player(1, true), player(2, false)], 1, null)).toBeNull();
  });

  it('seatAim takes a seat in the round that is not yours', () => {
    expect(seatAim(players, 1, 4)).toBe(4);
    expect(seatAim(players, 1, 1)).toBeNull();
    expect(seatAim(players, 1, 3)).toBeNull();
    expect(seatAim(players, 1, 6)).toBeNull();
  });
});
