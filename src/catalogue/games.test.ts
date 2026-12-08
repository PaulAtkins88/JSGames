import { describe, expect, it } from 'vitest';
import { catalogue, filterGames, GAMES, gameHref } from './games';

describe('catalogue', () => {
  it('has unique game ids', () => {
    const ids = GAMES.map((game) => game.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('links external games over https and local games to a page in this site', () => {
    for (const game of GAMES) {
      const href = gameHref(game);
      if (game.kind === 'external') expect(href).toMatch(/^https:\/\//);
      else expect(href).toMatch(/^[a-z_-]+\/index\.html$/);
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

  it('lists Rubble Rumble, tagged multiplayer, only when its room server is live', () => {
    const rubble = (live: boolean) => catalogue(live).find((game) => game.id === 'rubble-rumble');
    expect(rubble(false)).toBeUndefined();
    expect(rubble(true)?.tags).toContain('multiplayer');
    expect(catalogue(true).length).toBe(catalogue(false).length + 1);
  });
});
