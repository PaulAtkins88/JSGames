import { CHARGE_COLOURS, CHARGE_ICON_COLOUR } from './colours';
import type { ChargeKind } from './rules/cells';

/**
 * Draws one charge as a square of its colour with a small icon on it, at (`x`, `y`) and `size` pixels
 * wide. The board, the mini boards and the bank all use it, so a charge looks the same everywhere.
 * Rubble is a stack of three bricks, Spike an upward triangle, Tilt a slanted bar; the kinds of #26
 * get a plain diamond until they have their own.
 */
export function drawChargeIcon(
  ctx: CanvasRenderingContext2D,
  charge: ChargeKind,
  x: number,
  y: number,
  size: number,
): void {
  ctx.fillStyle = CHARGE_COLOURS[charge];
  ctx.fillRect(x, y, size, size);

  const pad = size * 0.2;
  const left = x + pad;
  const top = y + pad;
  const right = x + size - pad;
  const bottom = y + size - pad;
  const mid = x + size / 2;
  ctx.fillStyle = CHARGE_ICON_COLOUR;
  ctx.beginPath();
  switch (charge) {
    case 'rubble': {
      // A brick on top of two.
      const gap = Math.max(1, size * 0.06);
      const half = (right - left - gap) / 2;
      const brick = (bottom - top - gap) / 2;
      ctx.rect(mid - half / 2, top, half, brick);
      ctx.rect(left, top + brick + gap, half, brick);
      ctx.rect(left + half + gap, top + brick + gap, half, brick);
      break;
    }
    case 'spike':
      ctx.moveTo(mid, top);
      ctx.lineTo(right, bottom);
      ctx.lineTo(left, bottom);
      break;
    case 'tilt':
      // A bar leaning to the right, the way the stack shifts.
      ctx.moveTo(left + (right - left) * 0.3, top + (bottom - top) * 0.15);
      ctx.lineTo(right, top + (bottom - top) * 0.15);
      ctx.lineTo(right - (right - left) * 0.3, bottom - (bottom - top) * 0.15);
      ctx.lineTo(left, bottom - (bottom - top) * 0.15);
      break;
    case 'leech':
    case 'echo':
    case 'sweep':
    case 'settle':
    case 'shield':
      ctx.moveTo(mid, top);
      ctx.lineTo(right, y + size / 2);
      ctx.lineTo(mid, bottom);
      ctx.lineTo(left, y + size / 2);
      break;
  }
  ctx.closePath();
  ctx.fill();
}
