import { describe, expect, it } from 'vitest';
import { routeOf } from './route';

describe('routeOf', () => {
  it('creates a room at /rooms/new', () => {
    expect(routeOf('/rooms/new')).toEqual({ kind: 'create' });
  });

  it('joins a room by its code', () => {
    expect(routeOf('/rooms/ABCD')).toEqual({ kind: 'join', code: 'ABCD' });
  });

  it('normalises the code', () => {
    expect(routeOf('/rooms/abcd')).toEqual({ kind: 'join', code: 'ABCD' });
  });

  it.each(['/rooms/AB0D', '/rooms/ABCDE', '/rooms/ABC', '/rooms/', '/rooms/ABCD/', '/rooms/ABCD/x', '/', '/new'])(
    'does not find %s',
    (path) => {
      expect(routeOf(path)).toEqual({ kind: 'notFound' });
    },
  );
});
