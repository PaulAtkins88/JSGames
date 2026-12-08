import {
  MAX_PLAYER_NAME_LENGTH,
  PROTOCOL_VERSION,
  type ClientMessage,
  type Seat,
  type ServerMessage,
} from '../protocol/messages';
import { byId } from '../dom';
import { ROOM_CODE_LENGTH } from '../protocol/roomCode';
import { checkCode, checkName, errorText, joinLink, playerLabel, roomCodeFromSearch } from './lobbyText';
import { openRoom, type RoomClient } from './roomClient';
import { ROOM_SERVER_URL } from './serverUrl';

const UNREACHABLE_TEXT = import.meta.env.DEV
  ? 'Could not reach the room server. Is npm run dev:rubble-server running?'
  : 'Could not reach the room server.';

/** Wires up the lobby once. Without a room server (a production build) the section stays hidden. */
export function startLobby(): void {
  const serverUrl = ROOM_SERVER_URL;
  if (serverUrl === null) {
    return;
  }

  const section = byId('lobby', HTMLElement);
  const formView = byId('lobbyForm', HTMLElement);
  const roomView = byId('lobbyRoom', HTMLElement);
  const nameInput = byId('lobbyName', HTMLInputElement);
  const codeInput = byId('lobbyCode', HTMLInputElement);
  const joinForm = byId('lobbyJoinForm', HTMLFormElement);
  const createButton = byId('lobbyCreate', HTMLButtonElement);
  const joinButton = byId('lobbyJoin', HTMLButtonElement);
  const codeLabel = byId('lobbyRoomCode', HTMLElement);
  const linkAnchor = byId('lobbyLink', HTMLAnchorElement);
  const copyButton = byId('lobbyCopy', HTMLButtonElement);
  const playerList = byId('lobbyPlayers', HTMLOListElement);
  const leaveButton = byId('lobbyLeave', HTMLButtonElement);
  const status = byId('lobbyStatus', HTMLElement);

  nameInput.maxLength = MAX_PLAYER_NAME_LENGTH;
  codeInput.maxLength = ROOM_CODE_LENGTH;

  let client: RoomClient | null = null;
  let mySeat: Seat | null = null;
  let showedError = false;

  const say = (text: string): void => {
    status.textContent = text;
  };

  const setConnecting = (connecting: boolean): void => {
    createButton.disabled = connecting;
    joinButton.disabled = connecting;
  };

  const showForm = (): void => {
    client = null;
    mySeat = null;
    setConnecting(false);
    roomView.hidden = true;
    formView.hidden = false;
  };

  const showRoom = (message: Extract<ServerMessage, { type: 'roomState' }>): void => {
    const link = joinLink(window.location.href, message.roomCode);
    codeLabel.textContent = message.roomCode;
    linkAnchor.href = link;
    linkAnchor.textContent = link;
    playerList.replaceChildren(
      ...message.players.map((player) => {
        const item = document.createElement('li');
        item.textContent = playerLabel(player, message.hostSeat, mySeat);
        return item;
      }),
    );
    formView.hidden = true;
    roomView.hidden = false;
  };

  const handleMessage = (message: ServerMessage): void => {
    switch (message.type) {
      case 'welcome':
        mySeat = message.seat;
        say('');
        break;
      case 'roomState':
        showRoom(message);
        break;
      case 'error':
        showedError = true;
        say(errorText(message.code));
        client?.close();
        showForm();
        break;
    }
  };

  const handleClose = (): void => {
    if (showedError) {
      return;
    }
    say(mySeat !== null ? 'Lost the connection to the room.' : UNREACHABLE_TEXT);
    showForm();
  };

  const connect = (path: string, build: (playerName: string) => ClientMessage): void => {
    const name = checkName(nameInput.value);
    if (!name.ok) {
      say(name.message);
      nameInput.focus();
      return;
    }
    client?.close();
    showedError = false;
    mySeat = null;
    setConnecting(true);
    say('Connecting...');
    client = openRoom(`${serverUrl}/rooms/${path}`, build(name.name), {
      onMessage: handleMessage,
      onClose: handleClose,
    });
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

  leaveButton.addEventListener('click', () => {
    client?.close();
    say('');
    showForm();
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
