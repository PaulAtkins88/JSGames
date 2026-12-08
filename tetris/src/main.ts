import clearLineUrl from '../assets/sound/clearLine.wav';
import clearLineFourUrl from '../assets/sound/clearLineFour.wav';
import { getHighScores, saveHighScore } from './datastore';
import { GRID_HEIGHT, GRID_WIDTH, canMoveTo, clearLines, createGrid, lockPiece, type Grid } from './grid';
import { MAX_NAME_LENGTH, earnsPlace } from './highScoreRules';
import { dropIntervalMs, scoreForLines, topScore, type HighScores } from './scoring';
import { TETROMINOES, randomTetromino, rotate, type Shape, type TetrominoName } from './tetrominoes';

// #region constants and types
const CELL_SIZE = 30;
const BEST_SCORE_STORAGE_KEY = 'bestScore';
/** Longest time one frame may advance the game, so a hidden tab does not drop a piece many rows on return. */
const MAX_FRAME_DELTA_MS = 250;
/** Minimum swipe distance in pixels; shorter touches are taps and are ignored. */
const MIN_SWIPE_PX = 20;

type Phase = 'idle' | 'running' | 'paused' | 'over';

interface ActivePiece {
  readonly name: TetrominoName;
  readonly shape: Shape;
  readonly row: number;
  readonly col: number;
}
// #endregion

// #region DOM
function byId<T extends HTMLElement | SVGElement>(id: string, type: abstract new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) {
    throw new Error(`Missing or wrong element type: #${id}`);
  }
  return element;
}

function get2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('2D canvas is not supported');
  }
  return context;
}

const canvas = byId('gameCanvas', HTMLCanvasElement);
const ctx = get2dContext(canvas);
const nextCanvas = byId('nextTetrominoCanvas', HTMLCanvasElement);
const nextCtx = get2dContext(nextCanvas);
const scoreLabel = byId('score', HTMLElement);
const bestScoreLabel = byId('bestScore', HTMLElement);
const gameOverOverlay = byId('gameOverOverlay', HTMLElement);
const gameOverScreen = byId('gameOverScreen', HTMLElement);
const startButton = byId('startButton', HTMLButtonElement);
const restartButton = byId('restartButton', HTMLButtonElement);
const highScoresButton = byId('highScoresButton', HTMLButtonElement);
const highScoresModal = byId('highScoresModal', HTMLDialogElement);
const highScoresTable = byId('highScoresTable', HTMLTableElement);
const musicButton = byId('musicButton', HTMLButtonElement);
const themeSong = byId('theme-song', HTMLAudioElement);
const clearLineSound = new Audio(clearLineUrl);
const clearLineFourSound = new Audio(clearLineFourUrl);
// #endregion

// #region state
let phase: Phase = 'idle';
let grid: Grid = createGrid();
let piece: ActivePiece | null = null;
let nextName: TetrominoName = randomTetromino();
let score = 0;
let bestScore = readStoredBestScore();
let accumulatedTime = 0;
let lastTime = 0;
let frameId: number | null = null;
let musicEnabled = true;
/** True while the high scores dialog holds a game it paused, so closing the dialog resumes it. */
let pausedForHighScores = false;
// #endregion

// #region helpers
function readStoredBestScore(): number {
  const stored = Number(localStorage.getItem(BEST_SCORE_STORAGE_KEY));
  return Number.isFinite(stored) ? stored : 0;
}

function showScores(): void {
  scoreLabel.textContent = String(score);
  bestScoreLabel.textContent = String(bestScore);
}

/** Plays a clip from the start. Browsers may reject playback (autoplay policy), which is not an error here. */
function playClip(audio: HTMLAudioElement): void {
  audio.currentTime = 0;
  audio.play().catch(() => undefined);
}

function startMusic(): void {
  if (musicEnabled && themeSong.paused) {
    themeSong.play().catch(() => undefined);
  }
}

function setMusicEnabled(enabled: boolean): void {
  musicEnabled = enabled;
  musicButton.setAttribute('aria-pressed', String(enabled));
  if (enabled) {
    // Only start playing once a game is under way; before that the first Start click does it.
    if (phase === 'running') {
      startMusic();
    }
  } else {
    themeSong.pause();
  }
}

function setGameOverVisible(visible: boolean): void {
  const display = visible ? 'block' : 'none';
  gameOverOverlay.style.display = display;
  gameOverScreen.style.display = display;
}

/** One start control: Start before the first game, Restart after; hidden at game over, where the board offers Restart. */
function syncStartButton(): void {
  startButton.textContent = phase === 'idle' ? 'Start' : 'Restart';
  startButton.hidden = phase === 'over';
}

function raiseBestScore(): void {
  if (score > bestScore) {
    bestScore = score;
    localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(bestScore));
  }
}
// #endregion

// #region game logic
/** Makes the queued piece current and queues another. Returns false if it has no room (game over). */
function spawnPiece(): boolean {
  const name = nextName;
  nextName = randomTetromino();
  piece = { name, shape: TETROMINOES[name].shape, row: 0, col: Math.floor(GRID_WIDTH / 2) };
  return canMoveTo(grid, piece.row, piece.col, piece.shape);
}

function tryMove(rowDelta: number, colDelta: number): boolean {
  if (!piece || !canMoveTo(grid, piece.row + rowDelta, piece.col + colDelta, piece.shape)) {
    return false;
  }
  piece = { ...piece, row: piece.row + rowDelta, col: piece.col + colDelta };
  return true;
}

function tryRotate(): void {
  if (!piece) {
    return;
  }
  const rotated = rotate(piece.shape);
  if (canMoveTo(grid, piece.row, piece.col, rotated)) {
    piece = { ...piece, shape: rotated };
  }
}

function hardDrop(): void {
  while (tryMove(1, 0)) {
    // Keep dropping until the piece rests on something.
  }
}

/** Advances the game by one gravity step: fall, or lock then clear lines then spawn. */
function step(): void {
  if (!piece || tryMove(1, 0)) {
    return;
  }
  grid = lockPiece(grid, piece.name, piece.shape, piece.row, piece.col);

  // Clear lines before spawning, so a lock that clears rows cannot end the game.
  const result = clearLines(grid);
  grid = result.grid;
  if (result.linesCleared > 0) {
    score += scoreForLines(result.linesCleared);
    raiseBestScore();
    showScores();
    playClip(result.linesCleared >= 4 ? clearLineFourSound : clearLineSound);
  }

  if (!spawnPiece()) {
    void endGame();
  }
}

async function endGame(): Promise<void> {
  phase = 'over';
  setGameOverVisible(true);
  syncStartButton();
  restartButton.focus();
  raiseBestScore();
  showScores();

  const highScores = await getHighScores();
  // null means the table could not be loaded, so we cannot tell whether this is a high score.
  if (!highScores || !earnsPlace(score, highScores)) {
    return;
  }
  const playerName = prompt(
    `You got a high score! Please enter your name (up to ${MAX_NAME_LENGTH} letters or numbers):`,
  )?.trim();
  if (playerName) {
    await saveHighScore(playerName, score);
  }
}

function startNewGame(): void {
  setGameOverVisible(false);
  score = 0;
  grid = createGrid();
  nextName = randomTetromino();
  spawnPiece();
  accumulatedTime = 0;
  phase = 'running';
  syncStartButton();
  showScores();
  startMusic();
  startLoop();
  void refreshBestScoreFromServer();
}

function togglePause(): void {
  if (phase === 'running') {
    phase = 'paused';
  } else if (phase === 'paused') {
    phase = 'running';
    startLoop();
  }
}

async function refreshBestScoreFromServer(): Promise<void> {
  const highScores = await getHighScores();
  bestScore = Math.max(bestScore, topScore(highScores));
  showScores();
}
// #endregion

// #region rendering and loop
function render(): void {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let r = 0; r < GRID_HEIGHT; r++) {
    for (let c = 0; c < GRID_WIDTH; c++) {
      ctx.fillStyle = 'black';
      ctx.fillRect(c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      ctx.strokeStyle = 'gray';
      ctx.strokeRect(c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      const cell = grid[r]?.[c];
      if (cell) {
        ctx.fillStyle = TETROMINOES[cell].color;
        ctx.fillRect(c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      }
    }
  }
  if (piece) {
    ctx.fillStyle = TETROMINOES[piece.name].color;
    for (const [r, shapeRow] of piece.shape.entries()) {
      for (const [c, filled] of shapeRow.entries()) {
        if (filled === 1) {
          ctx.fillRect((piece.col + c) * CELL_SIZE, (piece.row + r) * CELL_SIZE, CELL_SIZE, CELL_SIZE);
        }
      }
    }
  }
}

function drawNextPiece(): void {
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const { shape, color } = TETROMINOES[nextName];
  const offsetX = (nextCanvas.width - (shape[0]?.length ?? 0) * CELL_SIZE) / 2;
  const offsetY = (nextCanvas.height - shape.length * CELL_SIZE) / 2;
  nextCtx.fillStyle = color;
  for (const [r, shapeRow] of shape.entries()) {
    for (const [c, filled] of shapeRow.entries()) {
      if (filled === 1) {
        nextCtx.fillRect(offsetX + c * CELL_SIZE, offsetY + r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      }
    }
  }
}

function frame(): void {
  frameId = null;
  if (phase !== 'running') {
    return;
  }
  const now = performance.now();
  accumulatedTime += Math.min(now - lastTime, MAX_FRAME_DELTA_MS);
  lastTime = now;

  const interval = dropIntervalMs(score);
  while (accumulatedTime >= interval && phase === 'running') {
    step();
    accumulatedTime -= interval;
  }

  render();
  drawNextPiece();
  if (phase === 'running') {
    frameId = requestAnimationFrame(frame);
  }
}

/** (Re)starts the animation loop with fresh timing; never leaves two loops running. */
function startLoop(): void {
  if (frameId !== null) {
    cancelAnimationFrame(frameId);
  }
  lastTime = performance.now();
  frameId = requestAnimationFrame(frame);
}
// #endregion

// #region high scores modal
async function showHighScores(): Promise<void> {
  const highScores: HighScores = (await getHighScores()) ?? {};
  highScoresTable.replaceChildren();
  const entries = Object.entries(highScores).sort(([, a], [, b]) => b - a);
  if (entries.length === 0) {
    highScoresTable.insertRow().insertCell(0).textContent = 'No scores yet';
  }
  for (const [player, playerScore] of entries) {
    const row = highScoresTable.insertRow();
    row.insertCell(0).textContent = player;
    row.insertCell(1).textContent = String(playerScore);
  }
  // A second click can land while the table loads, so only open it once.
  if (highScoresModal.open) {
    return;
  }
  // The board cannot be steered behind the dialog, so hold the game until it closes.
  pausedForHighScores = phase === 'running';
  if (pausedForHighScores) {
    togglePause();
  }
  highScoresModal.showModal();
}

function onHighScoresClosed(): void {
  if (pausedForHighScores && phase === 'paused') {
    togglePause();
  }
  pausedForHighScores = false;
  highScoresButton.focus();
}
// #endregion

// #region input
window.addEventListener('keydown', (event) => {
  // Keys pressed in the high scores dialog belong to the dialog, not the board behind it.
  if (phase !== 'running' || highScoresModal.open) {
    return;
  }
  switch (event.key) {
    case 'ArrowLeft':
      tryMove(0, -1);
      break;
    case 'ArrowRight':
      tryMove(0, 1);
      break;
    case 'ArrowDown':
      tryMove(1, 0);
      break;
    case 'ArrowUp':
      tryRotate();
      break;
    case ' ':
      hardDrop();
      break;
    default:
      return;
  }
  // Stop the arrow keys and space scrolling the page.
  event.preventDefault();
});

let touchStartX = 0;
let touchStartY = 0;

canvas.addEventListener('touchstart', (event) => {
  const touch = event.touches.item(0);
  if (touch) {
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
  }
});

canvas.addEventListener('touchend', (event) => {
  const touch = event.changedTouches.item(0);
  if (!touch || phase !== 'running') {
    return;
  }
  const diffX = touch.clientX - touchStartX;
  const diffY = touch.clientY - touchStartY;
  if (Math.max(Math.abs(diffX), Math.abs(diffY)) < MIN_SWIPE_PX) {
    return;
  }
  if (Math.abs(diffX) > Math.abs(diffY)) {
    tryMove(0, diffX < 0 ? -1 : 1);
  } else if (diffY < 0) {
    tryRotate();
  } else {
    tryMove(1, 0);
  }
});

/** Wires a button click, then drops focus so Space and Enter keep controlling the game, not the button. */
function onClick(id: string, handler: () => void): void {
  const button = byId(id, HTMLElement);
  button.addEventListener('click', () => {
    handler();
    button.blur();
  });
}

onClick('startButton', startNewGame);
onClick('restartButton', startNewGame);
onClick('pauseButton', togglePause);
// Not onClick: focus goes into the dialog, then back to this button when it closes.
highScoresButton.addEventListener('click', () => void showHighScores());
// The native dialog closes on Escape and on its Close button (a method="dialog" form); add a click on the backdrop.
// The dialog has no padding, so a press and release both on the dialog itself landed outside the cabinet. Checking the
// press too stops a drag that starts inside (selecting a name) and ends outside from closing it.
let pressedOnBackdrop = false;
highScoresModal.addEventListener('pointerdown', (event) => {
  pressedOnBackdrop = event.target === highScoresModal;
});
highScoresModal.addEventListener('click', (event) => {
  if (pressedOnBackdrop && event.target === highScoresModal) {
    highScoresModal.close();
  }
});
highScoresModal.addEventListener('close', onHighScoresClosed);
// Not onClick: the toggle keeps focus, so a keyboard player can switch it again or tab onwards.
musicButton.addEventListener('click', () => setMusicEnabled(!musicEnabled));
// #endregion

showScores();
render();
drawNextPiece();
