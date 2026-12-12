import { startLobby } from './lobby/lobby';
import { byId } from './dom';
import { context2d, drawBoard, drawFalling } from './boardView';
import { decodeBoard } from './protocol/boardRows';
import { SEATS, type PlayerSummary, type Seat } from './protocol/messages';
import type { ChargeKind } from './rules/cells';
import type { LandingCharge } from './rules/charges';
import { MAX_INCOMING_ROWS } from './rules/rubble';
import {
  applyAction,
  dropIntervalMs,
  fallingPiece,
  ghostPiece,
  gravityStep,
  PLAYER_ACTIONS,
  resync,
  spawnNext,
  startRound,
  type PlayerAction,
  type PlayerRound,
} from './playerRound';
import { BankView, IncomingChargesView } from './online/bankView';
import { MiniBoards } from './online/miniBoards';
import {
  afterForcedLock,
  afterLockAccepted,
  applyRoomVerdict,
  bankCommand,
  isInRound,
  lockMessage,
  opponentsInRound,
  roundFromSnapshot,
  type BankCommand,
  type RoundSnapshotMessage,
  seatAim,
  tabAim,
} from './online/onlinePlay';
import type { RoomSession, RoundMessage } from './online/roomSession';
import {
  countdownLabel,
  incomingText,
  ECHO_READY_TEXT,
  KNOCKED_OUT_HEADING,
  LEECH_MISSED_TEXT,
  NEXT_ROUND_TEXT,
  RECONNECTING_ROUND_TEXT,
  RESYNC_TEXT,
  ROUND_ENDED_HEADING,
  roundOverHeading,
  WATCHING_JOIN_TEXT,
  WATCHING_TEXT,
} from './online/roundText';

// #region constants and types
const CELL_SIZE = 30;
/** Longest time one frame may advance the game, so a hidden tab does not drop a piece many rows on return. */
const MAX_FRAME_DELTA_MS = 250;
/** How long "Go!" stays up once the countdown ends. */
const GO_SHOWN_MS = 700;

/** `countdown` is an online round about to start; `over` has the overlay up (knocked out, or the round is over). */
type Phase = 'idle' | 'countdown' | 'running' | 'paused' | 'over';
/** Whose round the board shows: a solo one, or this player's part of an online one (or its result). */
type BoardMode = 'solo' | 'online';

const KEY_ACTIONS: Readonly<Record<string, PlayerAction>> = {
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
const canvas = byId('board', HTMLCanvasElement);
const ctx = context2d(canvas);
const linesLabel = byId('lines', HTMLElement);
const overlay = byId('roundOverlay', HTMLElement);
const overlayHeading = byId('roundOverlayHeading', HTMLElement);
const overlayDetail = byId('roundOverlayDetail', HTMLElement);
const playAgainButton = byId('playAgainButton', HTMLButtonElement);
const countdown = byId('countdown', HTMLElement);
const roundStatus = byId('roundStatus', HTMLElement);
const startButton = byId('startButton', HTMLButtonElement);
const pauseButton = byId('pauseButton', HTMLButtonElement);
const incomingMeter = byId('incomingMeter', HTMLElement);
const incomingCharges = new IncomingChargesView(byId('incomingCharges', HTMLElement));
const bankPanel = byId('bankPanel', HTMLElement);
const bankView = new BankView(byId('bank', HTMLElement));
const echoReady = byId('echoReady', HTMLElement);
echoReady.textContent = ECHO_READY_TEXT;
const miniBoards = new MiniBoards(byId('opponents', HTMLElement), byId('opponentBoards', HTMLElement), sendAim);
// #endregion

// #region state
let phase: Phase = 'idle';
/**
 * `mode` is whose round the board shows; `online` is the session of the round in progress, null
 * between rounds. After `roundOver` the board still shows the online result (`mode: 'online'`,
 * `online: null`), and solo play between rounds is allowed on purpose.
 */
let mode: BoardMode = 'solo';
let round: PlayerRound | null = null;
/** This player's bank, front first: only ever what the room server last sent in `bankChanged`. */
let bank: readonly ChargeKind[] = [];
/** The room whose round is in progress, from `roundStarting` until the round ends or the player leaves. */
let online: RoomSession | null = null;
/** True from `roundStarting` until the room state that names who is in the round. */
let awaitingPlayers = false;
/** True while this page watches a round it is not in (it joined late, or rejoined after being knocked out). */
let watching = false;
/**
 * Where Tab moves on from: the aim this player last asked for, or the one the room server last said,
 * whichever came later. Quick Tabs then move on from a request whose reply is still on its way. The
 * mini boards only ever show the server's aim.
 */
let aimFrom: Seat | null = null;
let countdownEndsAt = 0;
let goTimer: number | undefined;
let accumulatedTime = 0;
let lastTime = 0;
let frameId: number | null = null;
// #endregion

// #region helpers
function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

/** Solo controls: Start before the first round, Restart after. All hidden while an online round runs. */
function syncButtons(): void {
  startButton.textContent = phase === 'idle' || phase === 'over' ? 'Start' : 'Restart';
  // Play again in the overlay stands in for Start after a solo knock-out.
  startButton.hidden = online !== null || (phase === 'over' && mode === 'solo');
  pauseButton.hidden = online !== null;
  pauseButton.textContent = phase === 'paused' ? 'Resume' : 'Pause';
  pauseButton.disabled = phase !== 'running' && phase !== 'paused';
}

function showLines(): void {
  linesLabel.textContent = String(round?.linesCleared ?? 0);
}

function say(text: string): void {
  roundStatus.textContent = text;
}

/** Updates the countdown only when its text changes, so the live region reads each number once. */
function showCountdown(text: string): void {
  if (countdown.textContent !== text) {
    countdown.textContent = text;
  }
}

function showOverlay(heading: string, detail: string): void {
  overlayHeading.textContent = heading;
  overlayDetail.textContent = detail;
  overlayDetail.hidden = detail === '';
  playAgainButton.hidden = mode !== 'solo';
  overlay.hidden = false;
  // Focus the heading, not Play again: a button activates on keyup, so the Space that knocked
  // the player out would otherwise start a new round at once. The next Tab reaches Play again.
  overlayHeading.focus();
}

/** The meter is as tall as the board: its fill is `rows` of `MAX_INCOMING_ROWS`. */
incomingMeter.style.setProperty('--max-rows', String(MAX_INCOMING_ROWS));
incomingMeter.setAttribute('aria-valuemax', String(MAX_INCOMING_ROWS));

function showIncoming(rows: number, charges: readonly LandingCharge[] = []): void {
  incomingMeter.style.setProperty('--rows', String(rows));
  incomingMeter.setAttribute('aria-valuenow', String(rows));
  incomingMeter.setAttribute('aria-valuetext', incomingText(rows, charges));
  incomingCharges.show(charges);
}

function showEcho(armed: boolean): void {
  echoReady.hidden = !armed;
}

function showBank(next: readonly ChargeKind[]): void {
  bank = next;
  bankView.show(next);
}

/** The bank and its buttons are on view for the length of an online round, empty at the start and the end. */
function setBankShown(shown: boolean): void {
  showBank([]);
  showEcho(false);
  bankPanel.hidden = !shown;
}

function showAim(seat: Seat | null): void {
  aimFrom = seat;
  miniBoards.markAim(seat);
}

/** Asks the room server to aim at `seat`; the aim shows once it answers with `aimChanged`. */
function sendAim(seat: Seat): void {
  if (online !== null) {
    aimFrom = seat;
    online.send({ type: 'aim', seat });
  }
}

/** Clears what an online round left on the board: the overlay, countdown, status, meter and mini boards. */
function clearRoundExtras(): void {
  window.clearTimeout(goTimer);
  watching = false;
  showAim(null);
  showIncoming(0);
  setBankShown(false);
  incomingMeter.hidden = true;
  overlay.hidden = true;
  showCountdown('');
  say('');
  miniBoards.clear();
}
// #endregion

// #region game flow
function setRound(next: PlayerRound | null): void {
  round = next;
  showLines();
  if (next?.state.kind === 'knockedOut' && phase !== 'over') {
    // Out of the round: the server sends no more aim or incoming, and any rows waiting have landed.
    showAim(null);
    showIncoming(0);
    setBankShown(false);
    phase = 'over';
    showOverlay(KNOCKED_OUT_HEADING, mode === 'online' ? WATCHING_TEXT : '');
    syncButtons();
  }
}

/**
 * Takes the round after an action or gravity step. A new lock spawns the next piece at once in solo
 * play; online, it is sent to the room server and the next piece waits for the reply.
 */
function advance(next: PlayerRound): void {
  const isNewLock = next !== round && next.state.kind === 'locked';
  if (isNewLock && online !== null) {
    const message = lockMessage(next);
    if (message !== null) {
      online.send(message);
    }
  }
  setRound(isNewLock && online === null ? spawnNext(next) : next);
}

function act(action: PlayerAction): void {
  if (phase === 'running' && round) {
    advance(applyAction(round, action));
    if (action === 'hardDrop') {
      // The next piece gets a full gravity interval, rather than what was left of the last one.
      accumulatedTime = 0;
    }
  }
}

function startNewRound(): void {
  if (online !== null) {
    return;
  }
  clearRoundExtras();
  mode = 'solo';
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
  if (online !== null) {
    return;
  }
  if (phase === 'running') {
    phase = 'paused';
  } else if (phase === 'paused') {
    phase = 'running';
    startLoop();
  }
  syncButtons();
}
// #endregion

// #region online round
/** `roundStarting`: a fresh board from the round's seed, replacing any solo round, after a countdown. */
function beginOnlineRound(session: RoomSession, seed: number, countdownMs: number): void {
  clearRoundExtras();
  online = session;
  mode = 'online';
  awaitingPlayers = true;
  incomingMeter.hidden = false;
  setBankShown(true);
  // A lobby button keeps focus after a click, and Space on a button is not a hard drop.
  if (document.activeElement instanceof HTMLButtonElement) {
    document.activeElement.blur();
  }
  accumulatedTime = 0;
  phase = 'countdown';
  countdownEndsAt = performance.now() + countdownMs;
  showCountdown(countdownLabel(countdownMs));
  setRound(startRound(seed));
  syncButtons();
  startLoop();
}

function tickCountdown(now: number): void {
  const remaining = countdownEndsAt - now;
  showCountdown(countdownLabel(remaining));
  if (remaining <= 0) {
    phase = 'running';
    accumulatedTime = 0;
    goTimer = window.setTimeout(() => showCountdown(''), GO_SHOWN_MS);
    syncButtons();
  }
}

/** A room state during the round: who is in it (the mini boards, once), who is out, and whether we are. */
function followRoom(players: readonly PlayerSummary[], mySeat: Seat | null): void {
  if (awaitingPlayers) {
    miniBoards.show(opponentsInRound(players, mySeat));
    awaitingPlayers = false;
  }
  miniBoards.markOut(players);
  if (watching) {
    miniBoards.stopAiming();
  }
  if (round) {
    setRound(applyRoomVerdict(round, isInRound(players, mySeat)));
  }
}

/**
 * `roundSnapshot`: this page joined a round already on, or rejoined it after a drop. It shows every
 * board in the round (the `boardChanged` messages that follow fill them in). A player still in the
 * round plays on from the server's state once the countdown it names is over; anyone else watches.
 */
function beginFromSnapshot(session: RoomSession, snapshot: RoundSnapshotMessage): void {
  clearRoundExtras();
  online = session;
  mode = 'online';
  awaitingPlayers = false;
  incomingMeter.hidden = false;
  setBankShown(true);
  if (document.activeElement instanceof HTMLButtonElement) {
    document.activeElement.blur();
  }
  const players = session.room?.players ?? [];
  miniBoards.show(opponentsInRound(players, session.seat));
  miniBoards.markOut(players);

  const own = snapshot.own;
  const rebuilt = roundFromSnapshot(snapshot);
  accumulatedTime = 0;
  if (own === null || rebuilt === null) {
    // Watching: no round of our own, so the main board stays empty and takes no input.
    watching = true;
    setBankShown(false);
    incomingMeter.hidden = true;
    miniBoards.stopAiming();
    phase = 'over';
    setRound(null);
    say(WATCHING_JOIN_TEXT);
    syncButtons();
    return;
  }
  showBank(own.bank);
  showEcho(own.echo);
  showIncoming(own.incoming, own.incomingCharges);
  showAim(own.aim);
  phase = snapshot.startsInMs > 0 ? 'countdown' : 'running';
  countdownEndsAt = performance.now() + snapshot.startsInMs;
  showCountdown(snapshot.startsInMs > 0 ? countdownLabel(snapshot.startsInMs) : '');
  setRound(rebuilt);
  syncButtons();
  startLoop();
}

function endOnlineRound(heading: string): void {
  online = null;
  showAim(null);
  showIncoming(0);
  setBankShown(false);
  miniBoards.stopAiming();
  phase = 'over';
  window.clearTimeout(goTimer);
  showCountdown('');
  say('');
  showOverlay(heading, NEXT_ROUND_TEXT);
  syncButtons();
}

function onRoundMessage(message: RoundMessage, session: RoomSession): void {
  if (message.type === 'roundStarting') {
    beginOnlineRound(session, message.seed, message.countdownMs);
  } else if (message.type === 'roundSnapshot') {
    beginFromSnapshot(session, message);
  } else if (online === session) {
    switch (message.type) {
      case 'roomState':
        if (message.phase === 'playing') {
          followRoom(message.players, session.seat);
        } else {
          // Back in the lobby with no `roundOver` seen: the round ended without telling us.
          endOnlineRound(ROUND_ENDED_HEADING);
        }
        break;
      case 'lockAccepted':
        if (round) {
          setRound(afterLockAccepted(round, message.pieceIndex, message.effects));
        }
        break;
      case 'forcedLock':
        if (round) {
          setRound(afterForcedLock(round, message));
          // The next piece gets a full gravity interval, as after a hard drop.
          accumulatedTime = 0;
        }
        break;
      case 'lockRejected':
        if (round) {
          setRound(resync(round, decodeBoard(message.board), message.pieceIndex));
          say(RESYNC_TEXT);
        }
        break;
      case 'boardChanged':
        miniBoards.draw(message.seat, decodeBoard(message.board));
        break;
      case 'aimChanged':
        showAim(message.seat);
        break;
      case 'incoming':
        showIncoming(message.rows, message.charges);
        break;
      case 'bankChanged':
        showBank(message.bank);
        break;
      case 'echoChanged':
        showEcho(message.armed);
        break;
      case 'leechMissed':
        say(LEECH_MISSED_TEXT);
        break;
      case 'roundOver':
        endOnlineRound(roundOverHeading(message.winner, session.seat, session.room?.players ?? []));
        break;
      default:
        // Every other round message is handled above: a new one fails to compile here.
        message satisfies never;
    }
  }
  render();
}

/** The connection dropped (the page is rejoining) or the room is back. The round carries on in the meantime. */
function onConnection(state: 'reconnecting' | 'connected'): void {
  if (state === 'reconnecting') {
    say(RECONNECTING_ROUND_TEXT);
  } else if (roundStatus.textContent === RECONNECTING_ROUND_TEXT) {
    say('');
  }
}

/** Leaving the room (or losing it) ends online play: the board goes back to solo idle. A solo round carries on. */
function onLeaveRoom(): void {
  online = null;
  showAim(null);
  showIncoming(0);
  setBankShown(false);
  if (mode === 'solo') {
    return;
  }
  clearRoundExtras();
  mode = 'solo';
  phase = 'idle';
  round = null;
  showLines();
  syncButtons();
  render();
}
// #endregion

// #region rendering and loop
function render(): void {
  drawBoard(ctx, round?.board ?? null, CELL_SIZE);
  const piece = round ? fallingPiece(round) : null;
  if (round && piece) {
    drawFalling(ctx, piece, ghostPiece(round), CELL_SIZE);
  }
}

function frame(): void {
  frameId = null;
  const now = performance.now();
  if (phase === 'countdown') {
    tickCountdown(now);
  } else if (phase === 'running' && round) {
    accumulatedTime += Math.min(now - lastTime, MAX_FRAME_DELTA_MS);
    if (round.state.kind !== 'falling') {
      // Waiting for the room server's reply to a lock: the next piece gets a full gravity interval.
      accumulatedTime = 0;
    }
    while (
      phase === 'running' &&
      round.state.kind === 'falling' &&
      accumulatedTime >= dropIntervalMs(round.linesCleared)
    ) {
      accumulatedTime -= dropIntervalMs(round.linesCleared);
      advance(gravityStep(round));
    }
  }
  lastTime = now;

  render();
  if (phase === 'running' || phase === 'countdown') {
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

const isSeat = (value: number): value is Seat => SEATS.some((seat) => seat === value);

/** Whether this player is in an online round and still playing it: aim and the bank work only then. */
function isPlayingOnline(): boolean {
  const mySeat = online?.seat ?? null;
  return (
    online !== null &&
    mySeat !== null &&
    (phase === 'countdown' || phase === 'running') &&
    round?.state.kind !== 'knockedOut' &&
    isInRound(online.room?.players ?? [], mySeat)
  );
}

/** Sends what a charge key or button asks for, or says why nothing was sent. */
function useBank(command: BankCommand): void {
  if (online === null || !isPlayingOnline()) {
    return;
  }
  const { send, text } = bankCommand(bank, command);
  if (send !== null) {
    online.send(send);
  }
  // A reason stays up until the next charge key: a charge that goes clears it.
  say(text ?? '');
}

const CHARGE_KEYS: Readonly<Record<string, BankCommand>> = {
  e: { kind: 'fire', at: 'aim' },
  E: { kind: 'fire', at: 'aim' },
  q: { kind: 'fire', at: 'self' },
  Q: { kind: 'fire', at: 'self' },
  r: { kind: 'cycle' },
  R: { kind: 'cycle' },
};

/**
 * Tab (never Shift+Tab, so keyboard users can always move focus) and 1 to 6 change the aim, but only
 * while this player is playing an online round. Returns true when the key was taken.
 */
function changeAim(event: KeyboardEvent): boolean {
  const session = online;
  const mySeat = session?.seat ?? null;
  const players = session?.room?.players ?? [];
  if (mySeat === null || !isPlayingOnline()) {
    return false;
  }
  if (event.shiftKey) {
    return false;
  }
  let seat: Seat | null;
  if (event.key === 'Tab') {
    seat = tabAim(players, mySeat, aimFrom);
  } else {
    const digit = Number(event.key);
    if (event.key.length !== 1 || !isSeat(digit)) {
      return false;
    }
    seat = seatAim(players, mySeat, digit);
  }
  event.preventDefault();
  // A held key aims once, not once per repeat.
  if (seat !== null && !event.repeat) {
    sendAim(seat);
  }
  return true;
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
    if ((phase === 'running' || phase === 'paused') && online === null) {
      togglePause();
      event.preventDefault();
    }
    return;
  }
  if (changeAim(event)) {
    return;
  }
  const chargeCommand = CHARGE_KEYS[event.key];
  if (chargeCommand !== undefined) {
    if (isPlayingOnline()) {
      event.preventDefault();
      // A held key fires once, not once per repeat.
      if (!event.repeat) {
        useBank(chargeCommand);
      }
    }
    return;
  }
  const action = KEY_ACTIONS[event.key];
  if (action === undefined || (phase !== 'running' && phase !== 'countdown')) {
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
onClick(byId('fireAimButton', HTMLButtonElement), () => useBank({ kind: 'fire', at: 'aim' }));
onClick(byId('fireSelfButton', HTMLButtonElement), () => useBank({ kind: 'fire', at: 'self' }));
onClick(byId('cycleBankButton', HTMLButtonElement), () => useBank({ kind: 'cycle' }));

const isPlayerAction = (value: string | undefined): value is PlayerAction =>
  PLAYER_ACTIONS.some((action) => action === value);

for (const key of document.querySelectorAll<HTMLButtonElement>('.rubble__key')) {
  const action = key.dataset['action'];
  if (!isPlayerAction(action)) {
    throw new Error(`Touch key has no valid action: ${String(action)}`);
  }
  onClick(key, () => {
    act(action);
    render();
  });
}

// A hidden tab pauses a solo round. An online round does not pause, but a hidden tab stops
// requestAnimationFrame, so the piece waits until the room server's lock deadline locks it
// (`forcedLock`) or the tab is back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && phase === 'running' && online === null) {
    togglePause();
  }
});
// #endregion

syncButtons();
render();
startLobby({ onRoundMessage, onConnection, onLeaveRoom });
