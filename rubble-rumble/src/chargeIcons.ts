import { CHARGE_COLOURS, CHARGE_ICON_COLOUR } from './colours';
import type { ChargeKind } from './rules/cells';

/**
 * Draws one charge as a square of its colour with a small icon on it, at (`x`, `y`) and `size` pixels
 * wide. The board, the mini boards and the bank all use it, so a charge looks the same everywhere.
 * Rubble is a stack of three bricks, Spike an upward triangle, Tilt a slanted bar, Leech a drop,
 * Echo two nested chevrons, Sweep two bars along the bottom, Settle a down arrow onto a bar and
 * Shield a shield.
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
      // A drop: a point on top over a round belly.
      ctx.moveTo(mid, top);
      ctx.lineTo(right - (right - left) * 0.1, top + (bottom - top) * 0.6);
      ctx.lineTo(right - (right - left) * 0.25, bottom - (bottom - top) * 0.05);
      ctx.lineTo(left + (right - left) * 0.25, bottom - (bottom - top) * 0.05);
      ctx.lineTo(left + (right - left) * 0.1, top + (bottom - top) * 0.6);
      break;
    case 'echo': {
      // Two chevrons pointing up, one above the other.
      const rise = (bottom - top) * 0.4;
      const thick = (bottom - top) * 0.16;
      for (const offset of [0, (bottom - top) * 0.42]) {
        ctx.moveTo(mid, top + offset);
        ctx.lineTo(right, top + offset + rise);
        ctx.lineTo(right, top + offset + rise + thick);
        ctx.lineTo(mid, top + offset + thick);
        ctx.lineTo(left, top + offset + rise + thick);
        ctx.lineTo(left, top + offset + rise);
        ctx.closePath();
      }
      break;
    }
    case 'sweep': {
      // Two bars along the bottom, the rows it clears.
      const bar = (bottom - top) * 0.22;
      const gap = (bottom - top) * 0.1;
      ctx.rect(left, bottom - bar, right - left, bar);
      ctx.rect(left, bottom - 2 * bar - gap, right - left, bar);
      break;
    }
    case 'settle': {
      // A down arrow landing on a bar.
      const bar = (bottom - top) * 0.2;
      const shaft = (right - left) * 0.2;
      const arrowBottom = bottom - bar - (bottom - top) * 0.08;
      const headTop = top + (arrowBottom - top) * 0.45;
      ctx.rect(left, bottom - bar, right - left, bar);
      ctx.moveTo(mid - shaft / 2, top);
      ctx.lineTo(mid + shaft / 2, top);
      ctx.lineTo(mid + shaft / 2, headTop);
      ctx.lineTo(right, headTop);
      ctx.lineTo(mid, arrowBottom);
      ctx.lineTo(left, headTop);
      ctx.lineTo(mid - shaft / 2, headTop);
      break;
    }
    case 'shield':
      // A heater shield: flat top, sides curving to a point.
      ctx.moveTo(left, top);
      ctx.lineTo(right, top);
      ctx.lineTo(right, top + (bottom - top) * 0.5);
      ctx.quadraticCurveTo(right, top + (bottom - top) * 0.85, mid, bottom);
      ctx.quadraticCurveTo(left, top + (bottom - top) * 0.85, left, top + (bottom - top) * 0.5);
      break;
  }
  ctx.closePath();
  ctx.fill();
}
