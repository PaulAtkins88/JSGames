import { pieceShape, type ActivePiece } from '../../src/shared/blocks/piece';
import { drawChargeIcon } from './chargeIcons';
import { RUBBLE_COLOUR, TETROMINO_COLOURS } from './colours';
import { BOARD_HEIGHT, BOARD_WIDTH, type Board, type BoardCell } from './rules/cells';

/** Canvas drawing for a board, shared by the main board and the mini boards. */

function colourOf(cell: Exclude<BoardCell, { kind: 'charge' }>): string {
  switch (cell.kind) {
    case 'tetromino':
      return TETROMINO_COLOURS[cell.name];
    case 'rubble':
      return RUBBLE_COLOUR;
  }
}

function fillCell(ctx: CanvasRenderingContext2D, cellSize: number, row: number, col: number): void {
  ctx.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
}

function forEachSquare(piece: ActivePiece, visit: (row: number, col: number) => void): void {
  for (const [r, shapeRow] of pieceShape(piece).entries()) {
    for (const [c, filled] of shapeRow.entries()) {
      if (filled === 1) {
        visit(piece.row + r, piece.col + c);
      }
    }
  }
}

/** Clears the canvas and draws the grid lines and every solid square. A null board draws empty. */
export function drawBoard(ctx: CanvasRenderingContext2D, board: Board | null, cellSize: number): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, BOARD_WIDTH * cellSize, BOARD_HEIGHT * cellSize);
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 1;
  for (let r = 0; r < BOARD_HEIGHT; r++) {
    for (let c = 0; c < BOARD_WIDTH; c++) {
      ctx.strokeRect(c * cellSize + 0.5, r * cellSize + 0.5, cellSize - 1, cellSize - 1);
      const cell = board?.[r]?.[c];
      if (cell?.kind === 'charge') {
        drawChargeIcon(ctx, cell.charge, c * cellSize, r * cellSize, cellSize);
      } else if (cell) {
        ctx.fillStyle = colourOf(cell);
        fillCell(ctx, cellSize, r, c);
      }
    }
  }
}

/** Draws the falling piece, with its ghost as an outline where it would land. */
export function drawFalling(
  ctx: CanvasRenderingContext2D,
  piece: ActivePiece,
  ghost: ActivePiece | null,
  cellSize: number,
): void {
  const colour = TETROMINO_COLOURS[piece.name];
  if (ghost) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    forEachSquare(ghost, (r, c) => {
      ctx.strokeRect(c * cellSize + 2, r * cellSize + 2, cellSize - 4, cellSize - 4);
    });
  }
  ctx.fillStyle = colour;
  forEachSquare(piece, (r, c) => fillCell(ctx, cellSize, r, c));
}

/** The 2D context of a canvas, or an error: every page that draws a board needs one. */
export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas is not supported');
  }
  return ctx;
}
