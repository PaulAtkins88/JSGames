import type { PlayerSummary, Seat } from '../protocol/messages';
import { BOARD_HEIGHT, BOARD_WIDTH, type Board } from '../rules/cells';
import { context2d, drawBoard } from '../boardView';
import { isInRound } from './onlinePlay';
import { AIM_TAG, AWAY_TAG, aimButtonLabel, miniBoardLabel } from './roundText';

const MINI_CELL_SIZE = 12;

interface MiniBoard {
  readonly name: string;
  readonly item: HTMLLIElement;
  readonly button: HTMLButtonElement;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
}

/**
 * One small board per opponent in the round, redrawn from their `boardChanged` messages. Each is a
 * button that aims at that player.
 */
export class MiniBoards {
  readonly #section: HTMLElement;
  readonly #list: HTMLElement;
  readonly #boards = new Map<Seat, MiniBoard>();

  readonly #onAim: (seat: Seat) => void;

  constructor(section: HTMLElement, list: HTMLElement, onAim: (seat: Seat) => void) {
    this.#section = section;
    this.#list = list;
    this.#onAim = onAim;
  }

  /** Replaces the boards with an empty one for each of `players`. Shows nothing when there are none. */
  show(players: readonly PlayerSummary[]): void {
    this.clear();
    for (const player of players) {
      const board = createMiniBoard(player.name);
      board.button.addEventListener('click', () => {
        this.#onAim(player.seat);
        // Drop focus so Space keeps hard-dropping, not pressing this button.
        board.button.blur();
      });
      this.#boards.set(player.seat, board);
      drawBoard(board.ctx, null, MINI_CELL_SIZE);
    }
    this.#list.replaceChildren(...Array.from(this.#boards.values(), (board) => board.item));
    this.#section.hidden = this.#boards.size === 0;
  }

  draw(seat: Seat, board: Board): void {
    const mini = this.#boards.get(seat);
    if (mini) {
      drawBoard(mini.ctx, board, MINI_CELL_SIZE);
    }
  }

  /** Dims and labels "Out" the board of everyone no longer in the round, and "Reconnecting" those who dropped. */
  markOut(players: readonly PlayerSummary[]): void {
    for (const [seat, mini] of this.#boards) {
      const out = !isInRound(players, seat);
      const away = players.some((player) => player.seat === seat && !player.connected);
      mini.item.classList.toggle('rubble__mini--out', out);
      mini.item.classList.toggle('rubble__mini--away', away && !out);
      mini.button.disabled = out;
      mini.button.setAttribute('aria-label', aimButtonLabel(mini.name, out));
      mini.canvas.setAttribute('aria-label', miniBoardLabel(mini.name, out, away));
    }
  }

  /** Marks the board of the aimed player (or none): pressed state, class and the visible "Aim" tag. */
  markAim(seat: Seat | null): void {
    for (const [boardSeat, mini] of this.#boards) {
      const aimed = boardSeat === seat;
      mini.button.setAttribute('aria-pressed', String(aimed));
      mini.item.classList.toggle('rubble__mini--aimed', aimed);
    }
  }

  /** The round is over: nobody can be aimed at, so every board stops being a live button. */
  stopAiming(): void {
    this.markAim(null);
    for (const mini of this.#boards.values()) {
      mini.button.disabled = true;
    }
  }

  clear(): void {
    this.#boards.clear();
    this.#list.replaceChildren();
    this.#section.hidden = true;
  }
}

function createMiniBoard(name: string): MiniBoard {
  const canvas = document.createElement('canvas');
  canvas.width = BOARD_WIDTH * MINI_CELL_SIZE;
  canvas.height = BOARD_HEIGHT * MINI_CELL_SIZE;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', miniBoardLabel(name, false));

  const screen = document.createElement('div');
  screen.className = 'screen rubble__mini-screen';
  screen.append(canvas);

  const out = document.createElement('span');
  out.className = 'rubble__mini-out';
  out.textContent = 'Out';
  // The canvas label already says so.
  out.setAttribute('aria-hidden', 'true');

  const away = document.createElement('span');
  away.className = 'rubble__mini-away';
  away.textContent = AWAY_TAG;
  // The canvas label already says so.
  away.setAttribute('aria-hidden', 'true');

  const aim = document.createElement('span');
  aim.className = 'rubble__mini-aim';
  aim.textContent = AIM_TAG;
  // The button's pressed state already says so.
  aim.setAttribute('aria-hidden', 'true');

  // A span, not a paragraph: a button holds phrasing content only.
  const caption = document.createElement('span');
  caption.className = 'rubble__mini-name';
  caption.append(name, aim, away, out);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'rubble__mini-button';
  button.setAttribute('aria-label', aimButtonLabel(name, false));
  button.setAttribute('aria-pressed', 'false');
  button.append(screen, caption);

  const item = document.createElement('li');
  item.className = 'rubble__mini';
  item.append(button);
  return { name, item, button, canvas, ctx: context2d(canvas) };
}
