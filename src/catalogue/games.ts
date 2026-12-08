import neonDoomPitThumb from './thumbnails/neon-doom-pit.png';
import paperclipsThumb from './thumbnails/paperclips.png';
import rubbleRumbleThumb from './thumbnails/rubble-rumble.png';
import snakeThumb from './thumbnails/snake.png';
import squashThumb from './thumbnails/squash.png';
import tetrisReactThumb from './thumbnails/tetris-react.png';
import tetrisThumb from './thumbnails/tetris.png';
import { ROOM_SERVER_URL } from '../../rubble-rumble/src/lobby/serverUrl';

export const TAGS = ['arcade', 'puzzle', '3d', 'multiplayer', 'idle'] as const;
export type Tag = (typeof TAGS)[number];

interface GameBase {
  readonly id: string;
  readonly title: string;
  readonly blurb: string;
  readonly thumbnail: string;
  readonly tags: readonly Tag[];
  /** Built with, shown on the card. */
  readonly stack: string;
}

/** A game served from this site, under its own folder. */
export interface LocalGame extends GameBase {
  readonly kind: 'local';
  readonly path: string;
}

/** A game hosted somewhere else and linked from the catalogue. */
export interface ExternalGame extends GameBase {
  readonly kind: 'external';
  readonly url: string;
  /** Shown under the blurb, e.g. a cold-start warning. */
  readonly note?: string;
}

export type Game = LocalGame | ExternalGame;

const RUBBLE_RUMBLE: LocalGame = {
  kind: 'local',
  id: 'rubble-rumble',
  title: 'Rubble Rumble',
  blurb:
    'A falling-block battle for 2 to 6 players. Clear lines to send rubble at your rivals, and be the last board standing. Share a room code to play with friends.',
  thumbnail: rubbleRumbleThumb,
  tags: ['puzzle', 'multiplayer'],
  stack: 'TypeScript, canvas, Cloudflare',
  path: 'rubble-rumble/index.html',
};

/**
 * The catalogue, with Rubble Rumble only when the page has a room server to play on: a production
 * build lists it once `VITE_RUBBLE_RUMBLE_URL` is set, so merging can never list a game whose
 * server is not live yet.
 */
export function catalogue(roomServerLive: boolean): readonly Game[] {
  return roomServerLive ? [...LISTED, RUBBLE_RUMBLE] : LISTED;
}

const LISTED: readonly Game[] = [
  {
    kind: 'external',
    id: 'squash',
    title: 'Pro Court Squash 3D',
    blurb:
      'A 3D squash match with a referee, proper scoring and an AI opponent that hits back. Play solo or challenge a friend online with a room code.',
    thumbnail: squashThumb,
    tags: ['3d', 'multiplayer'],
    stack: 'TypeScript, three.js',
    url: 'https://squash-game-w38n.onrender.com/',
    note: 'Online play wakes a free server, so the first match can take about a minute to connect.',
  },
  {
    kind: 'external',
    id: 'neon-doom-pit',
    title: 'Neon Doom Pit',
    blurb:
      'A compact arena shooter in the browser. Grab a callsign, enter the pit and see how many kills you can stack before your HP runs out.',
    thumbnail: neonDoomPitThumb,
    tags: ['3d', 'arcade'],
    stack: 'TypeScript, three.js',
    url: 'https://paulatkins88.github.io/neon-doom-pit/',
  },
  {
    kind: 'local',
    id: 'tetris',
    title: 'Tetris',
    blurb:
      'Falling blocks, the classic way. Arrow keys move, up rotates and space hard drops. Swipe on a phone. Top scores go on a shared leaderboard.',
    thumbnail: tetrisThumb,
    tags: ['arcade', 'puzzle'],
    stack: 'TypeScript, canvas',
    path: 'tetris/index.html',
  },
  {
    kind: 'local',
    id: 'tetris-react',
    title: 'Tetris (React)',
    blurb:
      'A second take on Tetris, built after a great tutorial by Conner Ardman, with a few features of my own on top of his clean boilerplate.',
    thumbnail: tetrisReactThumb,
    tags: ['arcade', 'puzzle'],
    stack: 'TypeScript, React',
    path: 'tetris_react/index.html',
  },
  {
    kind: 'local',
    id: 'snake',
    title: 'Snake',
    blurb:
      'Eat the apples, grow longer, go faster. Arrow keys or WASD steer, or swipe on a phone. Do not run into the walls or yourself.',
    thumbnail: snakeThumb,
    tags: ['arcade'],
    stack: 'TypeScript, canvas',
    path: 'snake/index.html',
  },
  {
    kind: 'external',
    id: 'paperclips',
    title: 'Paperclips',
    blurb:
      'An unofficial, non-commercial fan rebuild of the Universal Paperclips idle game. Make clips, sell clips, then scale up until things get out of hand.',
    thumbnail: paperclipsThumb,
    tags: ['idle'],
    stack: 'TypeScript, React',
    url: 'https://paulatkins88.github.io/paperclips/',
  },
];

export const GAMES: readonly Game[] = catalogue(ROOM_SERVER_URL !== null);

/** The games that carry a tag, or all of them when no tag is chosen. */
export function filterGames(games: readonly Game[], tag: Tag | null): readonly Game[] {
  return tag === null ? games : games.filter((game) => game.tags.includes(tag));
}

/** Where a card links to. */
export function gameHref(game: Game): string {
  switch (game.kind) {
    case 'local':
      return game.path;
    case 'external':
      return game.url;
  }
}
