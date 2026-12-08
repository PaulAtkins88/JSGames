import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../protocol/messages';
import { checkCode, checkName, errorText, joinLink, playerLabel, roomCodeFromSearch } from './lobbyText';

describe('errorText', () => {
  it('has a sentence for every error code', () => {
    for (const code of ERROR_CODES) {
      expect(errorText(code).length).toBeGreaterThan(10);
    }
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

describe('playerLabel', () => {
  const sam = { seat: 2, name: 'Sam' } as const;

  it('marks the host and you', () => {
    expect(playerLabel(sam, 2, 2)).toBe('Seat 2: Sam (host) (you)');
  });

  it('shows a plain player', () => {
    expect(playerLabel(sam, 1, 3)).toBe('Seat 2: Sam');
    expect(playerLabel(sam, 1, null)).toBe('Seat 2: Sam');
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
