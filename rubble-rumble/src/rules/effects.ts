import type { BoardEffect } from '../protocol/messages';
import { addSpike, tiltStack } from './attacks';
import type { Board } from './cells';
import { placeCharges } from './charges';
import { settleStack, sweepRows } from './defence';
import { addRubbleRows, type RubbleLanding } from './rubble';

/**
 * One change the room server made to a board after a lock, with every random choice already made.
 * The server and the page both apply effects with this, so their boards stay the same.
 */
export function applyEffect(board: Board, effect: BoardEffect): RubbleLanding {
  switch (effect.kind) {
    case 'chargesPlaced':
      return { board: placeCharges(board, effect.charges), overflowed: false };
    case 'rubbleRows':
      return addRubbleRows(board, effect.gapColumns);
    case 'spike':
      return addSpike(board, effect.column);
    case 'tilt':
      return { board: tiltStack(board, effect.direction), overflowed: false };
    case 'sweep':
      return { board: sweepRows(board), overflowed: false };
    case 'settle':
      return { board: settleStack(board), overflowed: false };
  }
}

/** Applies effects in order. Once one overflows, the player is knocked out and the rest are not applied. */
export function applyEffects(board: Board, effects: readonly BoardEffect[]): RubbleLanding {
  let landing: RubbleLanding = { board, overflowed: false };
  for (const effect of effects) {
    if (landing.overflowed) {
      break;
    }
    landing = applyEffect(landing.board, effect);
  }
  return landing;
}
