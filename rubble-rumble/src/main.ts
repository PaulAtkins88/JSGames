import { pieceShape, type ActivePiece } from '../../src/shared/blocks/piece';
import { startLobby } from './lobby/lobby';
import { CHARGE_COLOUR, RUBBLE_COLOUR, TETROMINO_COLOURS } from './colours';
import { BOARD_HEIGHT, BOARD_WIDTH, type BoardCell } from './rules/cells';
import {
  applyAction,
  dropIntervalMs,
  ghostPiece,
  gravityStep,
  SOLO_ACTIONS,
  startRound,
  type SoloAction,
  type SoloRound,
} from './solo';

// #region constants and types
const CELL_SIZE = 30;
/** Longest time one frame may advance the game, so a hidden tab does not drop a piece many rows on return. */
const MAX_FRAME_DELTA_MS = 250;

type Phase = 'idle' | 'running' | 'paused' | 'knockedOut';

const KEY_ACTIONS: Readonly<Record<string, SoloAction>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'rotateAnticlockwise',
  z: 'rotateClockwise',
  Z: 'rotateClockwise',
  ArrowDown: 'softDrop',
  ' ': 'hardDrop',
};
// #endregion

// #region DOM
function byId<T extends HTMLElement>(id: string, type: abstract new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) {
    throw new Error(`Missing or wrong element type: #${id}`);
  }
  return element;
}

const canvas = byId('board', HTMLCanvasElement);
const context = canvas.getContext('2d');
if (!context) {
  throw new Error('2D canvas is not supported');
}
const ctx = context;
const linesLabel = byId('lines', HTMLElement);
const overlay = byId('knockedOutOverlay', HTMLElement);
const knockedOutHeading = byId('knockedOutHeading', HTMLElement);
const playAgainButton = byId('playAgainButton', HTMLButtonElement);
const startButton = byId('startButton', HTMLButtonElement);
const pauseButton = byId('pauseButton', HTMLButtonElement);
// #endregion

// #region state
let phase: Phase = 'idle';
let round: SoloRound | null = null;
let accumulatedTime = 0;
let lastTime = 0;
let frameId: number | null = null;
// #endregion

// #region helpers
function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

/** One start control: Start before the first round, Restart after. */
function syncButtons(): void {
  startButton.textContent = phase === 'idle' ? 'Start' : 'Restart';
  startButton.hidden = phase === 'knockedOut';
  pauseButton.textContent = phase === 'paused' ? 'Resume' : 'Pause';
  pauseButton.disabled = phase === 'idle' || phase === 'knockedOut';
}

function showLines(): void {
  linesLabel.textContent = String(round?.linesCleared ?? 0);
}

function colourOf(cell: BoardCell): string {
  switch (cell.kind) {
    case 'tetromino':
      return TETROMINO_COLOURS[cell.name];
    case 'rubble':
      return RUBBLE_COLOUR;
    case 'charge':
      return CHARGE_COLOUR;
  }
}
// #endregion

// #region game flow
function setRound(next: SoloRound): void {
  round = next;
  showLines();
  if (next.status === 'knockedOut') {
    phase = 'knockedOut';
    overlay.hidden = false;
    syncButtons();
    // Focus the heading, not Play again: a button activates on keyup, so the Space that knocked
    // the player out would otherwise start a new round at once. The next Tab reaches Play again.
    knockedOutHeading.focus();
  }
}

function act(action: SoloAction): void {
  if (phase === 'running' && round) {
    setRound(applyAction(round, action));
    if (action === 'hardDrop') {
      // The next piece gets a full gravity interval, rather than what was left of the last one.
      accumulatedTime = 0;
    }
  }
}

function startNewRound(): void {
  overlay.hidden = true;
  accumulatedTime = 0;
  phase = 'running';
  setRound(startRound(newSeed()));
  syncButtons();
  render();
  if (phase === 'running') {
    startLoop();
  }
}

function togglePause(): void {
  if (phase === 'running') {
    phase = 'paused';
  } else if (phase === 'paused') {
    phase = 'running';
    startLoop();
  }
  syncButtons();
}
// #endregion

// #region rendering and loop
function fillCell(row: number, col: number): void {
  ctx.fillRect(col * CELL_SIZE, row * CELL_SIZE, CELL_SIZE, CELL_SIZE);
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

function render(): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 1;
  for (let r = 0; r < BOARD_HEIGHT; r++) {
    for (let c = 0; c < BOARD_WIDTH; c++) {
      ctx.strokeRect(c * CELL_SIZE + 0.5, r * CELL_SIZE + 0.5, CELL_SIZE - 1, CELL_SIZE - 1);
      const cell = round?.board[r]?.[c];
      if (cell) {
        ctx.fillStyle = colourOf(cell);
        fillCell(r, c);
      }
    }
  }
  if (!round?.piece) {
    return;
  }
  const colour = TETROMINO_COLOURS[round.piece.name];
  const ghost = ghostPiece(round);
  if (ghost) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    forEachSquare(ghost, (r, c) => {
      ctx.strokeRect(c * CELL_SIZE + 2, r * CELL_SIZE + 2, CELL_SIZE - 4, CELL_SIZE - 4);
    });
  }
  ctx.fillStyle = colour;
  forEachSquare(round.piece, fillCell);
}

function frame(): void {
  frameId = null;
  if (phase !== 'running' || !round) {
    return;
  }
  const now = performance.now();
  accumulatedTime += Math.min(now - lastTime, MAX_FRAME_DELTA_MS);
  lastTime = now;

  while (phase === 'running' && round && accumulatedTime >= dropIntervalMs(round.linesCleared)) {
    accumulatedTime -= dropIntervalMs(round.linesCleared);
    setRound(gravityStep(round));
  }

  render();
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

// #region input
/** True for a key press aimed at something the player types into, such as the lobby's name field. */
function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

window.addEventListener('keydown', (event) => {
  if (isTextField(event.target)) {
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  // A keyboard player who tabbed to a button and pressed Space means the button, not a hard drop.
  if (event.key === ' ' && event.target instanceof HTMLButtonElement) {
    return;
  }
  if (event.key === 'p' || event.key === 'P') {
    if (phase === 'running' || phase === 'paused') {
      togglePause();
      event.preventDefault();
    }
    return;
  }
  const action = KEY_ACTIONS[event.key];
  if (phase !== 'running' || action === undefined) {
    return;
  }
  act(action);
  render();
  // Stop the arrow keys and space scrolling the page.
  event.preventDefault();
});

/** Wires a button click, then drops focus so Space keeps hard-dropping, not pressing the button. */
function onClick(button: HTMLElement, handler: () => void): void {
  button.addEventListener('click', () => {
    handler();
    button.blur();
  });
}

onClick(startButton, startNewRound);
onClick(playAgainButton, startNewRound);
onClick(pauseButton, togglePause);

const isSoloAction = (value: string | undefined): value is SoloAction =>
  SOLO_ACTIONS.some((action) => action === value);

for (const key of document.querySelectorAll<HTMLButtonElement>('.rubble__key')) {
  const action = key.dataset['action'];
  if (!isSoloAction(action)) {
    throw new Error(`Touch key has no valid action: ${String(action)}`);
  }
  onClick(key, () => {
    act(action);
    render();
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && phase === 'running') {
    togglePause();
  }
});
// #endregion

syncButtons();
render();
startLobby();
