import type { ChargeKind } from './rules/cells';
import type { TetrominoName } from '../../src/shared/blocks/tetrominoes';

/** Board colours by tetromino. Presentation only, so it lives with the page, not the shared rules. */
export const TETROMINO_COLOURS: Readonly<Record<TetrominoName, string>> = {
  I: '#2ff3ff',
  J: '#4c7dff',
  L: '#ff9f2f',
  O: '#ffd23f',
  S: '#4cff8f',
  T: '#ff4fd8',
  Z: '#ff3b4e',
};

export const RUBBLE_COLOUR = '#8a8aa0';

/** Charge cells: none matches a tetromino colour or the rubble grey. Each has its own icon in `chargeIcons.ts`. */
export const CHARGE_COLOURS: Readonly<Record<ChargeKind, string>> = {
  rubble: '#a0623a',
  spike: '#f4f4ff',
  tilt: '#a35cff',
  leech: '#b0e04a',
  echo: '#3fb8a8',
  sweep: '#d8d8a0',
  settle: '#bf8f3f',
  shield: '#c0c8ff',
};

/** Icon strokes: dark enough to read on every charge colour. */
export const CHARGE_ICON_COLOUR = '#0b0720';
