import { describe, expect, it } from 'vitest';
import { filterGames, GAMES, gameHref } from './games';

describe('catalogue', () => {
  it('has unique game ids', () => {
    const ids = GAMES.map((game) => game.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('links external games over https and local games to a page in this site', () => {
    for (const game of GAMES) {
      const href = gameHref(game);
      if (game.kind === 'external') expect(href).toMatch(/^https:\/\//);
      else expect(href).toMatch(/^[a-z_]+\/index\.html$/);
    }
  });

  it('shows every game when no tag is chosen', () => {
    expect(filterGames(GAMES, null)).toEqual(GAMES);
  });

  it('shows only games with the chosen tag', () => {
    const multiplayer = filterGames(GAMES, 'multiplayer');
    expect(multiplayer.length).toBeGreaterThan(0);
    expect(multiplayer.every((game) => game.tags.includes('multiplayer'))).toBe(true);
  });
});
