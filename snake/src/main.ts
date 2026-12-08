import appleUrl from '../assets/graphics/apple.png';
import bodyBottomLeftUrl from '../assets/graphics/body_bottomleft.png';
import bodyBottomRightUrl from '../assets/graphics/body_bottomright.png';
import bodyHorizontalUrl from '../assets/graphics/body_horizontal.png';
import bodyTopLeftUrl from '../assets/graphics/body_topleft.png';
import bodyTopRightUrl from '../assets/graphics/body_topright.png';
import bodyVerticalUrl from '../assets/graphics/body_vertical.png';
import headDownUrl from '../assets/graphics/head_down.png';
import headLeftUrl from '../assets/graphics/head_left.png';
import headRightUrl from '../assets/graphics/head_right.png';
import headUpUrl from '../assets/graphics/head_up.png';
import tailDownUrl from '../assets/graphics/tail_down.png';
import tailLeftUrl from '../assets/graphics/tail_left.png';
import tailRightUrl from '../assets/graphics/tail_right.png';
import tailUpUrl from '../assets/graphics/tail_up.png';
import eatSoundUrl from '../assets/eat.mp3';
import gameOverSoundUrl from '../assets/gameover.wav';
import {
  GRID_COLS,
  GRID_ROWS,
  bodyShape,
  createGame,
  queueDirection,
  step,
  tailDirection,
  tickDelay,
  type BodyShape,
  type Direction,
  type GameState,
} from './game';

const CELL_SIZE = 20;
const HIGH_SCORE_KEY = 'highScore';
const SWIPE_THRESHOLD_PX = 30;
/** Longest frame gap we will catch up on, so a backgrounded tab does not fast-forward the game. */
const MAX_FRAME_MS = 250;

const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  W: 'up',
  s: 'down',
  S: 'down',
  a: 'left',
  A: 'left',
  d: 'right',
  D: 'right',
};

function requireElement<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`Missing #${id} element`);
  return element;
}

const canvas = requireElement('game-board', HTMLCanvasElement);
const startButton = requireElement('start-button', HTMLButtonElement);
const scoreLabel = requireElement('score', HTMLElement);
const highScoreLabel = requireElement('high-score', HTMLElement);
const context = canvas.getContext('2d');
if (!context) throw new Error('Canvas 2D context is unavailable');

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load ${src}`));
    image.src = src;
  });
}

interface Sprites {
  apple: HTMLImageElement;
  head: Record<Direction, HTMLImageElement>;
  tail: Record<Direction, HTMLImageElement>;
  body: Record<BodyShape, HTMLImageElement>;
}

async function loadSprites(): Promise<Sprites> {
  const [apple, up, down, left, right, tailUp, tailDown, tailLeft, tailRight, ...body] = await Promise.all([
    loadImage(appleUrl),
    loadImage(headUpUrl),
    loadImage(headDownUrl),
    loadImage(headLeftUrl),
    loadImage(headRightUrl),
    loadImage(tailUpUrl),
    loadImage(tailDownUrl),
    loadImage(tailLeftUrl),
    loadImage(tailRightUrl),
    loadImage(bodyHorizontalUrl),
    loadImage(bodyVerticalUrl),
    loadImage(bodyTopLeftUrl),
    loadImage(bodyTopRightUrl),
    loadImage(bodyBottomLeftUrl),
    loadImage(bodyBottomRightUrl),
  ]);
  const [horizontal, vertical, topLeft, topRight, bottomLeft, bottomRight] = body;
  if (!horizontal || !vertical || !topLeft || !topRight || !bottomLeft || !bottomRight) {
    throw new Error('Body sprites missing');
  }
  return {
    apple,
    head: { up, down, left, right },
    tail: { up: tailUp, down: tailDown, left: tailLeft, right: tailRight },
    body: { horizontal, vertical, topLeft, topRight, bottomLeft, bottomRight },
  };
}

const eatSound = new Audio(eatSoundUrl);
const gameOverSound = new Audio(gameOverSoundUrl);

function playSound(sound: HTMLAudioElement): void {
  sound.currentTime = 0;
  // Browsers may block playback until the user has interacted; that is not worth surfacing.
  sound.play().catch(() => undefined);
}

function readHighScore(): number {
  const stored = Number(localStorage.getItem(HIGH_SCORE_KEY));
  return Number.isFinite(stored) ? stored : 0;
}

function showHighScore(score: number): void {
  highScoreLabel.textContent = String(score);
}

function drawSprite(image: HTMLImageElement, cell: { x: number; y: number }): void {
  context?.drawImage(image, cell.x * CELL_SIZE, cell.y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
}

function drawText(text: string, y: number): void {
  if (!context) return;
  context.fillStyle = '#ffd23f';
  context.font = '48px "Press Start 2P", monospace';
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  context.fillText(text, canvas.width / 2, y);
}

function render(state: GameState, sprites: Sprites): void {
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);

  const { snake } = state;
  snake.forEach((segment, index) => {
    const previous = snake[index - 1];
    const next = snake[index + 1];
    if (!previous) {
      drawSprite(sprites.head[state.direction], segment);
    } else if (!next) {
      drawSprite(sprites.tail[tailDirection(segment, previous)], segment);
    } else {
      drawSprite(sprites.body[bodyShape(segment, previous, next)], segment);
    }
  });
  if (state.food) drawSprite(sprites.apple, state.food);

  scoreLabel.textContent = String(state.score);
  if (state.status === 'over') drawText('Game Over', canvas.height / 2);
}

async function main(): Promise<void> {
  const sprites = await loadSprites();
  let state = createGame();
  let highScore = readHighScore();
  let playing = false;
  let frameId = 0;
  let lastTime = 0;
  let elapsed = 0;
  showHighScore(highScore);
  render(state, sprites);

  const frame = (time: number): void => {
    elapsed += Math.min(time - lastTime, MAX_FRAME_MS);
    lastTime = time;

    while (state.status === 'running' && elapsed >= tickDelay(state.score)) {
      elapsed -= tickDelay(state.score);
      const previousScore = state.score;
      state = step(state);
      if (state.score > previousScore) {
        playSound(eatSound);
        if (state.score > highScore) {
          highScore = state.score;
          localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
          showHighScore(highScore);
        }
      }
    }

    render(state, sprites);
    if (state.status === 'running') {
      frameId = requestAnimationFrame(frame);
    } else {
      playing = false;
      playSound(gameOverSound);
      startButton.disabled = false;
    }
  };

  const turn = (direction: Direction): void => {
    if (!playing) return;
    state = queueDirection(state, direction);
  };

  startButton.addEventListener('click', () => {
    cancelAnimationFrame(frameId);
    state = createGame();
    elapsed = 0;
    lastTime = performance.now();
    playing = true;
    startButton.disabled = true;
    frameId = requestAnimationFrame(frame);
  });

  window.addEventListener('keydown', (event) => {
    const direction = KEY_DIRECTIONS[event.key];
    if (!direction || !playing) return;
    event.preventDefault();
    turn(direction);
  });

  // Swipe: the dominant axis of the finger's travel picks the direction.
  let swipeStart: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (event) => {
    swipeStart = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!swipeStart) return;
    const dx = event.clientX - swipeStart.x;
    const dy = event.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD_PX) return;
    if (Math.abs(dx) > Math.abs(dy)) turn(dx > 0 ? 'right' : 'left');
    else turn(dy > 0 ? 'down' : 'up');
  });
  canvas.addEventListener('pointercancel', () => {
    swipeStart = null;
  });
}

canvas.width = GRID_COLS * CELL_SIZE;
canvas.height = GRID_ROWS * CELL_SIZE;
void main();
