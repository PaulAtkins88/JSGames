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
export const CHARGE_COLOUR = '#ffffff';
