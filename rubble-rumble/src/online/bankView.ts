import { drawChargeIcon } from '../chargeIcons';
import { context2d } from '../boardView';
import type { LandingCharge } from '../rules/charges';
import { BANK_SIZE } from '../rules/charges';
import type { ChargeKind } from '../rules/cells';
import { bankText } from './roundText';

const SLOT_SIZE = 36;
const INCOMING_ICON_SIZE = 20;

function createCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  // The group's label says it all.
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

function drawEmptySlot(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#444';
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  ctx.setLineDash([]);
}

/** The five bank slots, front first: the last `bankChanged` this player was sent. The front slot is outlined. */
export class BankView {
  readonly #root: HTMLElement;
  readonly #slots: readonly { readonly canvas: HTMLCanvasElement; readonly ctx: CanvasRenderingContext2D }[];

  constructor(root: HTMLElement) {
    this.#root = root;
    this.#slots = Array.from({ length: BANK_SIZE }, (_, index) => {
      const canvas = createCanvas(SLOT_SIZE);
      canvas.className = index === 0 ? 'rubble__slot rubble__slot--front' : 'rubble__slot';
      return { canvas, ctx: context2d(canvas) };
    });
    root.replaceChildren(...this.#slots.map((slot) => slot.canvas));
    this.show([]);
  }

  show(bank: readonly ChargeKind[]): void {
    for (const [index, slot] of this.#slots.entries()) {
      const charge = bank[index];
      if (charge === undefined) {
        drawEmptySlot(slot.ctx, SLOT_SIZE);
      } else {
        drawChargeIcon(slot.ctx, charge, 0, 0, SLOT_SIZE);
      }
    }
    this.#root.setAttribute('aria-label', bankText(bank));
  }
}

/** The landing charges waiting (Spike, Tilt, Sweep, Settle), in the order they were fired, as small icons. */
export class IncomingChargesView {
  readonly #root: HTMLElement;

  constructor(root: HTMLElement) {
    this.#root = root;
  }

  show(charges: readonly LandingCharge[]): void {
    this.#root.replaceChildren(
      ...charges.map((charge) => {
        const canvas = createCanvas(INCOMING_ICON_SIZE);
        canvas.className = 'rubble__waiting-charge';
        drawChargeIcon(context2d(canvas), charge, 0, 0, INCOMING_ICON_SIZE);
        return canvas;
      }),
    );
    this.#root.hidden = charges.length === 0;
  }
}
