import {
  MAX_PLAYER_NAME_LENGTH,
  PROTOCOL_VERSION,
  isClosingError,
  type ClientMessage,
  type Seat,
  type ServerMessage,
} from '../protocol/messages';
import { byId } from '../dom';
import { ROOM_CODE_LENGTH } from '../protocol/roomCode';
import { RoomSession, type RoomState, type RoundListener } from '../online/roomSession';
import {
  canStartRound,
  checkCode,
  checkName,
  errorText,
  joinLink,
  playerLabel,
  roomCodeFromSearch,
  startLine,
} from './lobbyText';
import { ROOM_SERVER_URL } from './serverUrl';

const UNREACHABLE_TEXT = import.meta.env.DEV
  ? 'Could not reach the room server. Is npm run dev:rubble-server running?'
  : 'Could not reach the room server.';

const NO_SERVER_TEXT = 'Online rooms are not open yet. You can still play solo.';

/**
 * Wires up the lobby once, and passes the round's messages on to the board through `round`.
 * Without a room server (a production build with no `VITE_RUBBLE_RUMBLE_URL`) the section only
 * says so.
 */
export function startLobby(round: RoundListener): void {
  const section = byId('lobby', HTMLElement);
  const formView = byId('lobbyForm', HTMLElement);
  const status = byId('lobbyStatus', HTMLElement);

  const serverUrl = ROOM_SERVER_URL;
  if (serverUrl === null) {
    formView.hidden = true;
    status.textContent = NO_SERVER_TEXT;
    section.hidden = false;
    return;
  }

  const roomView = byId('lobbyRoom', HTMLElement);
  const nameInput = byId('lobbyName', HTMLInputElement);
  const codeInput = byId('lobbyCode', HTMLInputElement);
  const joinForm = byId('lobbyJoinForm', HTMLFormElement);
  const createButton = byId('lobbyCreate', HTMLButtonElement);
  const joinButton = byId('lobbyJoin', HTMLButtonElement);
  const codeLabel = byId('lobbyRoomCode', HTMLElement);
  const linkAnchor = byId('lobbyLink', HTMLAnchorElement);
  const copyButton = byId('lobbyCopy', HTMLButtonElement);
  const readyButton = byId('lobbyReady', HTMLButtonElement);
  const startRoundButton = byId('lobbyStartRound', HTMLButtonElement);
  const waitingLine = byId('lobbyWaiting', HTMLElement);
  const playerList = byId('lobbyPlayers', HTMLOListElement);
  const leaveButton = byId('lobbyLeave', HTMLButtonElement);

  nameInput.maxLength = MAX_PLAYER_NAME_LENGTH;
  codeInput.maxLength = ROOM_CODE_LENGTH;

  let session: RoomSession | null = null;

  const say = (text: string): void => {
    status.textContent = text;
  };

  const setConnecting = (connecting: boolean): void => {
    createButton.disabled = connecting;
    joinButton.disabled = connecting;
  };

  const showForm = (): void => {
    session = null;
    setConnecting(false);
    roomView.hidden = true;
    formView.hidden = false;
  };

  /** Ends online play on the board, then shows the form again. */
  const leaveRoom = (): void => {
    showForm();
    round.onLeaveRoom();
  };

  const showRoom = (room: RoomState, mySeat: Seat | null): void => {
    const link = joinLink(window.location.href, room.roomCode);
    codeLabel.textContent = room.roomCode;
    linkAnchor.href = link;
    linkAnchor.textContent = link;
    playerList.replaceChildren(
      ...room.players.map((player) => {
        const item = document.createElement('li');
        item.textContent = playerLabel(player, room, mySeat);
        return item;
      }),
    );
    const me = room.players.find((player) => player.seat === mySeat);
    readyButton.setAttribute('aria-pressed', String(me?.ready === true));
    startRoundButton.hidden = room.hostSeat !== mySeat;
    startRoundButton.disabled = !canStartRound(room);
    waitingLine.textContent = startLine(room, mySeat);
    formView.hidden = true;
    roomView.hidden = false;
  };

  const handleMessage = (from: RoomSession, message: ServerMessage): void => {
    // A session the player has already left may still deliver messages: ignore them.
    if (from !== session) {
      return;
    }
    switch (message.type) {
      case 'welcome':
        say('');
        break;
      case 'roomState':
        showRoom(message, from.seat);
        round.onRoundMessage(message, from);
        break;
      case 'error':
        say(errorText(message.code));
        // The session closes itself after a closing error; the player is back at the form.
        if (isClosingError(message.code)) {
          leaveRoom();
        }
        break;
      default:
        round.onRoundMessage(message, from);
    }
  };

  const handleLost = (from: RoomSession): void => {
    if (from !== session) {
      return;
    }
    say(from.seat !== null ? 'Lost the connection to the room.' : UNREACHABLE_TEXT);
    leaveRoom();
  };

  const connect = (path: string, build: (playerName: string) => ClientMessage): void => {
    const name = checkName(nameInput.value);
    if (!name.ok) {
      say(name.message);
      nameInput.focus();
      return;
    }
    session?.close();
    setConnecting(true);
    say('Connecting...');
    const opened: RoomSession = new RoomSession(`${serverUrl}/rooms/${path}`, build(name.name), {
      onMessage: (message) => handleMessage(opened, message),
      onLost: () => handleLost(opened),
    });
    session = opened;
  };

  createButton.addEventListener('click', () => {
    connect('new', (playerName) => ({ type: 'createRoom', protocolVersion: PROTOCOL_VERSION, playerName }));
  });

  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    // Enter in the name field submits this form too; with no code typed, the player may mean Create room.
    if (codeInput.value.trim() === '') {
      say('Type a room code to join, or press Create room.');
      codeInput.focus();
      return;
    }
    const code = checkCode(codeInput.value);
    if (!code.ok) {
      say(code.message);
      codeInput.focus();
      return;
    }
    connect(code.code, (playerName) => ({
      type: 'joinRoom',
      protocolVersion: PROTOCOL_VERSION,
      playerName,
      roomCode: code.code,
    }));
  });

  copyButton.addEventListener('click', () => {
    navigator.clipboard.writeText(linkAnchor.href).then(
      () => say('Link copied'),
      () => say('Could not copy: select the link instead'),
    );
  });

  readyButton.addEventListener('click', () => {
    say('');
    session?.send({ type: 'setReady', ready: readyButton.getAttribute('aria-pressed') !== 'true' });
  });

  startRoundButton.addEventListener('click', () => {
    say('');
    session?.send({ type: 'startRound' });
  });

  leaveButton.addEventListener('click', () => {
    session?.close();
    say('');
    leaveRoom();
    nameInput.focus();
  });

  // Shown before the focus call below: a hidden element cannot take focus.
  section.hidden = false;
  const linkedCode = roomCodeFromSearch(window.location.search);
  if (linkedCode !== null) {
    codeInput.value = linkedCode;
    nameInput.focus();
  }
}
