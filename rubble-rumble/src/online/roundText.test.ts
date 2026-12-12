import { describe, expect, it } from 'vitest';
import {
  aimButtonLabel,
  countdownLabel,
  GO_TEXT,
  bankText,
  chargeName,
  ECHO_READY_TEXT,
  incomingText,
  wrongWayText,
  miniBoardLabel,
  ROUND_ENDED_HEADING,
  roundOverHeading,
} from './roundText';

describe('countdownLabel', () => {
  it('counts whole seconds down, rounding up', () => {
    expect(countdownLabel(3000)).toBe('3');
    expect(countdownLabel(2001)).toBe('3');
    expect(countdownLabel(2000)).toBe('2');
    expect(countdownLabel(1)).toBe('1');
  });

  it('says go once the time is up', () => {
    expect(countdownLabel(0)).toBe(GO_TEXT);
    expect(countdownLabel(-50)).toBe(GO_TEXT);
  });
});

describe('roundOverHeading', () => {
  const players = [{ seat: 1, name: 'Ann', ready: false, tally: 0, inRound: false, connected: true }] as const;

  it('names the winner', () => {
    expect(roundOverHeading(1, 1, players)).toBe('You win the round!');
    expect(roundOverHeading(1, 2, players)).toBe('Ann wins the round');
    expect(roundOverHeading(null, 2, players)).toBe('Nobody wins the round');
  });

  it('falls back to the seat when the winner is not listed', () => {
    expect(roundOverHeading(4, 1, players)).toBe('Seat 4 wins the round');
  });
});

describe('miniBoardLabel', () => {
  it('says whose board it is, and when they are out', () => {
    expect(miniBoardLabel('Sam', false)).toBe("Sam's board");
    expect(miniBoardLabel('Sam', true)).toBe("Sam's board, out");
  });
});

describe('ROUND_ENDED_HEADING', () => {
  it('is a plain statement that needs no winner', () => {
    expect(ROUND_ENDED_HEADING).toBe('The round is over');
  });
});

describe('aimButtonLabel', () => {
  it('names who the button aims at', () => {
    expect(aimButtonLabel('Sam', false)).toBe('Aim at Sam');
    expect(aimButtonLabel('Sam', true)).toBe('Sam is out');
  });
});

describe('miniBoardLabel', () => {
  it('says when a board is out or its player is reconnecting', () => {
    expect(miniBoardLabel('Sam', false)).toBe("Sam's board");
    expect(miniBoardLabel('Sam', true)).toBe("Sam's board, out");
    expect(miniBoardLabel('Sam', false, true)).toBe("Sam's board, reconnecting");
    expect(miniBoardLabel('Sam', true, true)).toBe("Sam's board, out");
  });
});

describe('incomingText', () => {
  it('says none, one row or several rows of rubble incoming', () => {
    expect(incomingText(0)).toBe('No rubble incoming');
    expect(incomingText(1)).toBe('1 row of rubble incoming');
    expect(incomingText(3)).toBe('3 rows of rubble incoming');
  });
});

describe('incomingText with charges', () => {
  it('names waiting Spikes and Tilts after the rows', () => {
    expect(incomingText(0, ['spike'])).toBe('1 Spike incoming');
    expect(incomingText(2, ['spike', 'tilt', 'spike'])).toBe('2 rows of rubble, 2 Spikes, 1 Tilt incoming');
    expect(incomingText(0, [])).toBe('No rubble incoming');
  });

  it('counts the own Sweeps and Settles in a fixed order with plurals', () => {
    expect(incomingText(0, ['sweep'])).toBe('1 Sweep incoming');
    expect(incomingText(0, ['settle', 'sweep', 'settle', 'sweep'])).toBe('2 Sweeps, 2 Settles incoming');
    expect(incomingText(1, ['settle', 'tilt', 'sweep', 'spike'])).toBe(
      '1 row of rubble, 1 Spike, 1 Tilt, 1 Sweep, 1 Settle incoming',
    );
  });
});

describe('bankText', () => {
  it('names the charges front first and counts the empty slots', () => {
    expect(bankText([])).toBe('Bank: empty.');
    expect(bankText(['spike', 'rubble'])).toBe('Bank: Spike, Rubble. 3 empty.');
    expect(bankText(['spike', 'rubble', 'tilt', 'tilt', 'rubble'])).toBe(
      'Bank: Spike, Rubble, Tilt, Tilt, Rubble. Full.',
    );
  });
});

describe('wrongWayText', () => {
  it('says aim charges need an opponent', () => {
    expect(wrongWayText('rubble')).toBe('Rubble only works on an opponent.');
    expect(wrongWayText('spike')).toBe('Spike only works on an opponent.');
    expect(wrongWayText('tilt')).toBe('Tilt only works on an opponent.');
    expect(wrongWayText('leech')).toBe('Leech only works on an opponent.');
  });

  it('says self charges need yourself', () => {
    for (const charge of ['echo', 'sweep', 'settle', 'shield'] as const) {
      expect(wrongWayText(charge)).toBe(`${chargeName(charge)} only works on yourself.`);
    }
  });
});

describe('ECHO_READY_TEXT', () => {
  it('says the next attack is doubled', () => {
    expect(ECHO_READY_TEXT).toBe('Echo ready: your next attack is doubled');
  });
});
