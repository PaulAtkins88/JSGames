import { describe, expect, it } from 'vitest';
import {
  GRID_COLS,
  GRID_ROWS,
  bodyShape,
  createGame,
  placeFood,
  queueDirection,
  sameCell,
  step,
  tailDirection,
  tickDelay,
  type Cell,
  type Direction,
  type GameState,
} from './game';

const noRandom = (): number => 0;

/** A running game with a known snake (head first) and food well out of the way. */
function gameWith(snake: Cell[], direction: Direction, food: Cell | null = { x: 0, y: 0 }): GameState {
  return { snake, direction, queue: [], food, score: 0, status: 'running' };
}

const horizontalSnake = (): Cell[] => [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];

describe('movement', () => {
  it.each<[Direction, Cell]>([
    ['up', { x: 10, y: 9 }],
    ['down', { x: 10, y: 11 }],
    ['left', { x: 9, y: 10 }],
    ['right', { x: 11, y: 10 }],
  ])('moves the head one cell %s and keeps the length', (direction, expectedHead) => {
    const state = gameWith([{ x: 10, y: 10 }], direction);
    const next = step(state, noRandom);
    expect(next.snake).toEqual([expectedHead]);
    expect(next.status).toBe('running');
  });

  it('drags the body behind the head', () => {
    const next = step(gameWith(horizontalSnake(), 'right'), noRandom);
    expect(next.snake).toEqual([
      { x: 11, y: 10 },
      { x: 10, y: 10 },
      { x: 9, y: 10 },
    ]);
  });
});

describe('growth and food', () => {
  it('grows, scores and respawns food when the head reaches it', () => {
    const state = gameWith(horizontalSnake(), 'right', { x: 11, y: 10 });
    const next = step(state, noRandom);
    expect(next.snake).toHaveLength(4);
    expect(next.score).toBe(10);
    expect(next.food).not.toBeNull();
    expect(next.food && next.snake.some((part) => sameCell(part, next.food as Cell))).toBe(false);
  });

  it('never places food on the snake', () => {
    const snake: Cell[] = [];
    for (let x = 0; x < GRID_COLS; x++) snake.push({ x, y: 0 });
    for (const random of [0, 0.0001, 0.5, 0.9999]) {
      const food = placeFood(snake, () => random);
      expect(food).not.toBeNull();
      expect(snake.some((part) => food && sameCell(part, food))).toBe(false);
    }
  });

  it('returns no food when the board is full', () => {
    const full: Cell[] = [];
    for (let y = 0; y < GRID_ROWS; y++) for (let x = 0; x < GRID_COLS; x++) full.push({ x, y });
    expect(placeFood(full, noRandom)).toBeNull();
  });

  it('starts with food off the snake', () => {
    const game = createGame(noRandom);
    expect(game.food && game.snake.some((part) => sameCell(part, game.food as Cell))).toBe(false);
  });
});

describe('collisions', () => {
  it.each<[string, Cell, Direction]>([
    ['left', { x: 0, y: 5 }, 'left'],
    ['right', { x: GRID_COLS - 1, y: 5 }, 'right'],
    ['top', { x: 5, y: 0 }, 'up'],
    ['bottom', { x: 5, y: GRID_ROWS - 1 }, 'down'],
  ])('ends the game on the %s wall', (_wall, head, direction) => {
    const next = step(gameWith([head], direction), noRandom);
    expect(next.status).toBe('over');
    expect(next.snake).toEqual([head]);
  });

  it('ends the game when the head hits the body', () => {
    // A hook shape: moving left from (5,5) runs into (4,5).
    const snake: Cell[] = [
      { x: 5, y: 5 },
      { x: 5, y: 6 },
      { x: 4, y: 6 },
      { x: 4, y: 5 },
      { x: 4, y: 4 },
    ];
    expect(step(gameWith(snake, 'left'), noRandom).status).toBe('over');
  });

  it('allows the head to follow into the cell the tail is leaving', () => {
    // A 2x2 loop: the head moves into the tail's cell as the tail moves away.
    const snake: Cell[] = [
      { x: 5, y: 5 },
      { x: 5, y: 6 },
      { x: 4, y: 6 },
      { x: 4, y: 5 },
    ];
    expect(step(gameWith(snake, 'left'), noRandom).status).toBe('running');
  });

  it('ends the game when the head hits the tail on a growing tick', () => {
    const snake: Cell[] = [
      { x: 5, y: 5 },
      { x: 5, y: 6 },
      { x: 4, y: 6 },
      { x: 4, y: 5 },
    ];
    // Food on the tail's cell means the tail does not move away.
    expect(step(gameWith(snake, 'left', { x: 4, y: 5 }), noRandom).status).toBe('over');
  });

  it('ignores steps once the game is over', () => {
    const over: GameState = { ...gameWith(horizontalSnake(), 'right'), status: 'over' };
    expect(step(over, noRandom)).toBe(over);
  });
});

describe('direction input', () => {
  it('rejects a direct reversal', () => {
    const state = gameWith(horizontalSnake(), 'right');
    expect(queueDirection(state, 'left').queue).toEqual([]);
  });

  it('rejects repeating the current direction', () => {
    const state = gameWith(horizontalSnake(), 'right');
    expect(queueDirection(state, 'right').queue).toEqual([]);
  });

  it('applies a turn on the next tick', () => {
    const state = queueDirection(gameWith(horizontalSnake(), 'right'), 'up');
    const next = step(state, noRandom);
    expect(next.direction).toBe('up');
    expect(next.snake[0]).toEqual({ x: 10, y: 9 });
  });

  it('cannot reverse with two quick presses in one tick', () => {
    // Heading right, then up and left before the tick: left must wait for its own tick.
    let state = gameWith(horizontalSnake(), 'right');
    state = queueDirection(state, 'up');
    state = queueDirection(state, 'left');
    const first = step(state, noRandom);
    expect(first.direction).toBe('up');
    expect(first.snake[0]).toEqual({ x: 10, y: 9 });
    const second = step(first, noRandom);
    expect(second.direction).toBe('left');
    expect(second.snake[0]).toEqual({ x: 9, y: 9 });
    expect(second.status).toBe('running');
  });

  it('judges the second press against the first, so up then down is ignored', () => {
    let state = gameWith(horizontalSnake(), 'right');
    state = queueDirection(state, 'up');
    state = queueDirection(state, 'down');
    expect(state.queue).toEqual(['up']);
  });

  it('holds at most two queued turns', () => {
    let state = gameWith(horizontalSnake(), 'right');
    state = queueDirection(state, 'up');
    state = queueDirection(state, 'left');
    state = queueDirection(state, 'down');
    expect(state.queue).toEqual(['up', 'left']);
  });
});

describe('tickDelay', () => {
  it('starts at 100 ms and speeds up 1 ms per 10 points', () => {
    expect(tickDelay(0)).toBe(100);
    expect(tickDelay(10)).toBe(99);
    expect(tickDelay(250)).toBe(75);
  });

  it('never drops below 50 ms', () => {
    expect(tickDelay(500)).toBe(50);
    expect(tickDelay(100000)).toBe(50);
  });
});

describe('sprite selection', () => {
  const at = { x: 5, y: 5 };
  const left = { x: 4, y: 5 };
  const right = { x: 6, y: 5 };
  const above = { x: 5, y: 4 };
  const below = { x: 5, y: 6 };

  it('picks straight pieces', () => {
    expect(bodyShape(at, left, right)).toBe('horizontal');
    expect(bodyShape(at, above, below)).toBe('vertical');
  });

  it('names corners for the two sides they join, whichever way the snake travels', () => {
    expect(bodyShape(at, above, left)).toBe('topLeft');
    expect(bodyShape(at, left, above)).toBe('topLeft');
    expect(bodyShape(at, above, right)).toBe('topRight');
    expect(bodyShape(at, below, left)).toBe('bottomLeft');
    expect(bodyShape(at, right, below)).toBe('bottomRight');
  });

  it('points the tail away from the segment ahead of it', () => {
    expect(tailDirection(at, left)).toBe('right');
    expect(tailDirection(at, right)).toBe('left');
    expect(tailDirection(at, above)).toBe('down');
    expect(tailDirection(at, below)).toBe('up');
  });
});
