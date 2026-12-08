import { describe, expect, it } from 'vitest';
import {
  aimButtonLabel,
  countdownLabel,
  GO_TEXT,
  incomingText,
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
  const players = [{ seat: 1, name: 'Ann', ready: false, tally: 0, inRound: false }] as const;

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

describe('incomingText', () => {
  it('says none, one row or several rows of rubble incoming', () => {
    expect(incomingText(0)).toBe('No rubble incoming');
    expect(incomingText(1)).toBe('1 row of rubble incoming');
    expect(incomingText(3)).toBe('3 rows of rubble incoming');
  });
});
