import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../protocol/messages';
import type { PlayerSummary, Seat } from '../protocol/messages';
import {
  canStartRound,
  checkCode,
  checkName,
  errorText,
  forgetsSeat,
  lostText,
  joinLink,
  playerLabel,
  roomCodeFromSearch,
  startLine,
  type RoomSummary,
} from './lobbyText';

describe('errorText', () => {
  it('has a sentence for every error code', () => {
    for (const code of ERROR_CODES) {
      expect(errorText(code).length).toBeGreaterThan(10);
    }
  });
});

describe('errorText for a seat that cannot be taken back', () => {
  it('says the seat is gone rather than blaming the code', () => {
    expect(errorText('roomNotFound', true)).toContain('expired');
    expect(errorText('roomNotFound')).toBe('No room has that code. Check it and try again.');
    expect(errorText('roomFull', true)).toBe(errorText('roomFull'));
  });

  it('says a start needs connected players', () => {
    expect(errorText('cannotStart')).toContain('connected');
  });
});

describe('forgetsSeat', () => {
  it('keeps the seat after a rate limit and drops it after any other closing error', () => {
    expect(forgetsSeat('rateLimited')).toBe(false);
    expect(forgetsSeat('roomNotFound')).toBe(true);
    expect(forgetsSeat('invalidMessage')).toBe(true);
  });
});

describe('lostText', () => {
  it('says why the page stopped trying', () => {
    expect(lostText('replaced')).toContain('Another tab');
    expect(lostText('gaveUp')).toContain('Reload');
  });
});

describe('joinLink', () => {
  it('keeps the page and sets only the room', () => {
    expect(joinLink('https://games.example/rubble-rumble/?x=1&room=ZZZZ#top', 'AB23')).toBe(
      'https://games.example/rubble-rumble/?room=AB23',
    );
  });
});

describe('roomCodeFromSearch', () => {
  it('normalises a code', () => {
    expect(roomCodeFromSearch('?room=ab23')).toBe('AB23');
  });

  it('is null when missing or not a code', () => {
    expect(roomCodeFromSearch('')).toBeNull();
    expect(roomCodeFromSearch('?room=0OI1')).toBeNull();
  });
});

const player = (seat: Seat, name: string, fields: Partial<PlayerSummary> = {}): PlayerSummary => ({
  seat,
  name,
  ready: false,
  tally: 0,
  inRound: false,
  connected: true,
  ...fields,
});

const lobby = (players: readonly PlayerSummary[], hostSeat: Seat = 1): RoomSummary => ({
  hostSeat,
  phase: 'lobby',
  players,
});

describe('playerLabel', () => {
  it('marks the host and you, with ready and the tally', () => {
    const sam = player(2, 'Sam', { ready: true, tally: 1 });
    expect(playerLabel(sam, lobby([sam], 2), 2)).toBe('Seat 2: Sam (host) (you): ready, 1 win');
  });

  it('shows a plain player who is not ready', () => {
    const sam = player(2, 'Sam', { tally: 3 });
    expect(playerLabel(sam, lobby([sam]), 3)).toBe('Seat 2: Sam: not ready, 3 wins');
    expect(playerLabel(sam, lobby([sam]), null)).toBe('Seat 2: Sam: not ready, 3 wins');
  });

  it('shows a dropped player as reconnecting, whatever the phase', () => {
    const sam = player(2, 'Sam', { connected: false, ready: true, inRound: true });
    expect(playerLabel(sam, lobby([sam]), 1)).toBe('Seat 2: Sam: reconnecting, 0 wins');
    expect(playerLabel(sam, { hostSeat: 1, phase: 'playing', players: [sam] }, 1)).toBe(
      'Seat 2: Sam: reconnecting, 0 wins',
    );
  });

  it('shows who is playing and who is watching during a round', () => {
    const playing: RoomSummary = { hostSeat: 1, phase: 'playing', players: [] };
    expect(playerLabel(player(1, 'Ann', { inRound: true }), playing, null)).toBe('Seat 1: Ann (host): playing, 0 wins');
    expect(playerLabel(player(2, 'Sam'), playing, null)).toBe('Seat 2: Sam: watching, 0 wins');
  });
});

describe('canStartRound', () => {
  const ann = player(1, 'Ann', { ready: true });
  const sam = player(2, 'Sam', { ready: true });

  it('needs the lobby, 2 players and everyone ready', () => {
    expect(canStartRound(lobby([ann, sam]))).toBe(true);
    expect(canStartRound(lobby([ann]))).toBe(false);
    expect(canStartRound(lobby([ann, { ...sam, ready: false }]))).toBe(false);
    expect(canStartRound({ ...lobby([ann, sam]), phase: 'playing' })).toBe(false);
  });

  it('leaves out players who are reconnecting', () => {
    const away = player(3, 'Jo', { connected: false });
    expect(canStartRound(lobby([ann, sam, away]))).toBe(true);
    expect(canStartRound(lobby([ann, away]))).toBe(false);
    expect(canStartRound(lobby([ann, { ...sam, ready: false }, away]))).toBe(false);
  });
});

describe('startLine', () => {
  const ann = player(1, 'Ann');
  const sam = player(2, 'Sam');
  const jo = player(3, 'Jo');

  it('tells a guest to wait for the host', () => {
    expect(startLine(lobby([ann, sam]), 2)).toBe('Waiting for the host to start.');
  });

  it('tells the host who is missing', () => {
    expect(startLine(lobby([ann]), 1)).toBe('Waiting for another player to join.');
    expect(startLine(lobby([{ ...ann, ready: true }, sam]), 1)).toBe('Waiting for Sam to get ready.');
    expect(startLine(lobby([ann, sam, jo]), 1)).toBe('Waiting for you, Sam and Jo to get ready.');
    expect(
      startLine(
        lobby([
          { ...ann, ready: true },
          { ...sam, ready: true },
        ]),
        1,
      ),
    ).toBe('Everyone is ready.');
  });

  it('does not wait for a player who is reconnecting to get ready', () => {
    const away = player(3, 'Jo', { connected: false });
    expect(startLine(lobby([{ ...ann, ready: true }, { ...sam, ready: true }, away]), 1)).toBe('Everyone is ready.');
    expect(startLine(lobby([{ ...ann, ready: true }, away]), 1)).toBe(
      'Waiting for another player to join or reconnect.',
    );
  });

  it('tells a late joiner to wait for the next round', () => {
    const room: RoomSummary = { hostSeat: 1, phase: 'playing', players: [{ ...ann, inRound: true }, sam] };
    expect(startLine(room, 2)).toBe('A round is on. You play in the next one.');
    expect(startLine(room, 1)).toBe('The round is on.');
  });
});

describe('checkName', () => {
  it('trims a good name', () => {
    expect(checkName('  Sam ')).toEqual({ ok: true, name: 'Sam' });
  });

  it('rejects empty and too long names', () => {
    expect(checkName('   ').ok).toBe(false);
    expect(checkName('x'.repeat(17)).ok).toBe(false);
  });
});

describe('checkCode', () => {
  it('accepts a code in any case', () => {
    expect(checkCode(' ab23 ')).toEqual({ ok: true, code: 'AB23' });
  });

  it('rejects a bad code', () => {
    expect(checkCode('AB2').ok).toBe(false);
  });
});
