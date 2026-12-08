import { describe, expect, it } from 'vitest';
import { checkSubmission, earnsPlace, isHighScores, MAX_NAME_LENGTH, rankTopScores } from './highScoreRules';

describe('checkSubmission', () => {
  it.each(['Ann', 'Paul A', "O'Brien", 'J.R.', 'Zoë', '李雷', 'player_2', 'x-ray'])('accepts the name %s', (name) => {
    expect(checkSubmission({ name, score: 500 })).toEqual({ ok: true, submission: { name, score: 500 } });
  });

  it('trims and collapses spaces in the name', () => {
    expect(checkSubmission({ name: '  Paul \t A  ', score: 500 })).toEqual({
      ok: true,
      submission: { name: 'Paul A', score: 500 },
    });
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['too long', 'a'.repeat(MAX_NAME_LENGTH + 1)],
    ['markup', '<script>'],
    ['an emoji', 'Ann 🎮'],
    ['a leading symbol', '-Ann'],
  ])('rejects a name that is %s', (_label, name) => {
    expect(checkSubmission({ name, score: 500 }).ok).toBe(false);
  });

  it('counts characters, not UTF-16 units, against the length limit', () => {
    expect(checkSubmission({ name: '𠀀'.repeat(MAX_NAME_LENGTH), score: 500 }).ok).toBe(true);
  });

  it.each([0, -50, 75, 50.5, Number.NaN, Infinity, 1_000_050])('rejects the score %s', (score) => {
    expect(checkSubmission({ name: 'Ann', score }).ok).toBe(false);
  });

  it.each([null, 'Ann', 900, [], { name: 'Ann' }, { score: 900 }])('rejects the input %j', (input) => {
    expect(checkSubmission(input).ok).toBe(false);
  });
});

describe('rankTopScores', () => {
  it('keeps the best entries, highest first, ties by name', () => {
    const ranked = rankTopScores(
      [
        { name: 'Cat', score: 100 },
        { name: 'Bob', score: 300 },
        { name: 'Ann', score: 300 },
        { name: 'Dan', score: 50 },
      ],
      3,
    );

    expect(Object.entries(ranked)).toEqual([
      ['Ann', 300],
      ['Bob', 300],
      ['Cat', 100],
    ]);
  });
});

describe('isHighScores', () => {
  it('accepts a name-to-score table', () => {
    expect(isHighScores({ Ann: 300, Bob: 100 })).toBe(true);
    expect(isHighScores({})).toBe(true);
  });

  it.each([null, [], 'scores', { Ann: '300' }, { Ann: Number.NaN }])('rejects %j', (value) => {
    expect(isHighScores(value)).toBe(false);
  });
});

describe('earnsPlace', () => {
  const fullTable = Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`p${i}`, (i + 1) * 100]));

  it('takes any valid score while the table has a free place', () => {
    expect(earnsPlace(50, { ann: 4450 })).toBe(true);
    expect(earnsPlace(950, {})).toBe(true);
  });

  it('takes a score that beats the lowest entry of a full table', () => {
    expect(earnsPlace(150, fullTable, 3)).toBe(true);
  });

  it('refuses a score that only ties or trails the lowest entry of a full table', () => {
    expect(earnsPlace(100, fullTable, 3)).toBe(false);
    expect(earnsPlace(50, fullTable, 3)).toBe(false);
  });

  it('refuses a score the endpoint would reject', () => {
    expect(earnsPlace(0, {})).toBe(false);
    expect(earnsPlace(75, {})).toBe(false);
  });
});
