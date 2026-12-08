// Pure Snake rules. Everything here works in grid cells and has no DOM access, so it can be unit tested.

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Cell {
  x: number;
  y: number;
}

export type GameStatus = 'running' | 'over';

export interface GameState {
  /** Head first. */
  snake: Cell[];
  /** The direction the snake moved on the last tick (or will move on the first). */
  direction: Direction;
  /** Direction changes waiting for upcoming ticks, oldest first. */
  queue: Direction[];
  /** Null only when the snake fills the whole board. */
  food: Cell | null;
  score: number;
  status: GameStatus;
}

/** Returns a number in [0, 1), like Math.random. Injectable so tests are deterministic. */
export type RandomSource = () => number;

export const GRID_COLS = 40;
export const GRID_ROWS = 30;
export const POINTS_PER_FOOD = 10;
export const MAX_QUEUED_TURNS = 2;

const MAX_DELAY_MS = 100;
const MIN_DELAY_MS = 50;
const INITIAL_LENGTH = 5;

const STEP: Record<Direction, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE: Record<Direction, Direction> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

export const sameCell = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y;

const isOutOfBounds = ({ x, y }: Cell): boolean => x < 0 || y < 0 || x >= GRID_COLS || y >= GRID_ROWS;

/** Picks a uniformly random cell not occupied by the snake, or null if there is none. */
export function placeFood(snake: readonly Cell[], random: RandomSource): Cell | null {
  const free: Cell[] = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const cell = { x, y };
      if (!snake.some((part) => sameCell(part, cell))) free.push(cell);
    }
  }
  return free[Math.floor(random() * free.length)] ?? null;
}

export function createGame(random: RandomSource = Math.random): GameState {
  const head: Cell = { x: 10, y: 10 };
  const snake = Array.from({ length: INITIAL_LENGTH }, (_, i) => ({ x: head.x - i, y: head.y }));
  return { snake, direction: 'right', queue: [], food: placeFood(snake, random), score: 0, status: 'running' };
}

/**
 * Queues a turn for an upcoming tick. It is judged against the last queued direction (or the current
 * one), so a reverse or a repeat is ignored, and at most MAX_QUEUED_TURNS are held. Two quick presses
 * such as up then left are applied on consecutive ticks, never both within the same tick.
 */
export function queueDirection(state: GameState, requested: Direction): GameState {
  if (state.status !== 'running' || state.queue.length >= MAX_QUEUED_TURNS) return state;
  const reference = state.queue.at(-1) ?? state.direction;
  if (requested === reference || requested === OPPOSITE[reference]) return state;
  return { ...state, queue: [...state.queue, requested] };
}

/** Advances the game by one tick. */
export function step(state: GameState, random: RandomSource = Math.random): GameState {
  if (state.status !== 'running') return state;

  const [queued, ...queue] = state.queue;
  const direction = queued ?? state.direction;
  const [oldHead] = state.snake;
  if (!oldHead) return state;
  const head: Cell = { x: oldHead.x + STEP[direction].x, y: oldHead.y + STEP[direction].y };

  const eats = state.food !== null && sameCell(head, state.food);
  // On a non-growing tick the tail cell is vacated, so the head may legally move into it.
  const occupied = eats ? state.snake : state.snake.slice(0, -1);
  if (isOutOfBounds(head) || occupied.some((part) => sameCell(part, head))) {
    return { ...state, direction, queue, status: 'over' };
  }

  const snake = [head, ...occupied];
  if (!eats) return { ...state, snake, direction, queue };

  const food = placeFood(snake, random);
  return {
    ...state,
    snake,
    direction,
    queue,
    food,
    score: state.score + POINTS_PER_FOOD,
    status: food ? 'running' : 'over',
  };
}

/** Milliseconds per tick: 100 ms minus 1 ms per 10 points, never below 50 ms. */
export function tickDelay(score: number): number {
  return Math.max(MAX_DELAY_MS - Math.floor(score / 10), MIN_DELAY_MS);
}

export type BodyShape = 'horizontal' | 'vertical' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

type Side = 'top' | 'bottom' | 'left' | 'right';

const sideOf = (from: Cell, to: Cell): Side => {
  if (to.x < from.x) return 'left';
  if (to.x > from.x) return 'right';
  return to.y < from.y ? 'top' : 'bottom';
};

/**
 * Which body sprite joins the two neighbours of a segment. A corner sprite is named for the two sides
 * it connects: body_topleft joins the neighbours above and to the left of the segment.
 */
export function bodyShape(segment: Cell, previous: Cell, next: Cell): BodyShape {
  const sides = new Set<Side>([sideOf(segment, previous), sideOf(segment, next)]);
  if (sides.has('left') && sides.has('right')) return 'horizontal';
  if (sides.has('top') && sides.has('bottom')) return 'vertical';
  const vertical = sides.has('top') ? 'top' : 'bottom';
  const horizontal = sides.has('left') ? 'Left' : 'Right';
  return `${vertical}${horizontal}`;
}

/** The way the tail points: away from the segment in front of it. */
export function tailDirection(tail: Cell, ahead: Cell): Direction {
  const toward = sideOf(tail, ahead);
  return OPPOSITE[toward === 'top' ? 'up' : toward === 'bottom' ? 'down' : toward];
}
