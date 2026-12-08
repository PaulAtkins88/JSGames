import type { PlayerSummary, Seat } from '../protocol/messages';
import { BOARD_HEIGHT, BOARD_WIDTH, type Board } from '../rules/cells';
import { context2d, drawBoard } from '../boardView';
import { isInRound } from './onlinePlay';
import { miniBoardLabel } from './roundText';

const MINI_CELL_SIZE = 12;

interface MiniBoard {
  readonly name: string;
  readonly item: HTMLLIElement;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
}

/** One small board per opponent in the round, redrawn from their `boardChanged` messages. */
export class MiniBoards {
  readonly #section: HTMLElement;
  readonly #list: HTMLElement;
  readonly #boards = new Map<Seat, MiniBoard>();

  constructor(section: HTMLElement, list: HTMLElement) {
    this.#section = section;
    this.#list = list;
  }

  /** Replaces the boards with an empty one for each of `players`. Shows nothing when there are none. */
  show(players: readonly PlayerSummary[]): void {
    this.clear();
    for (const player of players) {
      const board = createMiniBoard(player.name);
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

  /** Dims and labels "Out" the board of everyone no longer in the round. */
  markOut(players: readonly PlayerSummary[]): void {
    for (const [seat, mini] of this.#boards) {
      const out = !isInRound(players, seat);
      mini.item.classList.toggle('rubble__mini--out', out);
      mini.canvas.setAttribute('aria-label', miniBoardLabel(mini.name, out));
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

  const caption = document.createElement('p');
  caption.className = 'rubble__mini-name';
  caption.append(name, out);

  const item = document.createElement('li');
  item.className = 'rubble__mini';
  item.append(screen, caption);
  return { name, item, canvas, ctx: context2d(canvas) };
}
