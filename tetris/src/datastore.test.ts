import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHighScoreStore } from './datastore';

const URL = 'https://scores.example.test/';

function fakeFetch(response: Response | Error) {
  return vi.fn((_input: string, _init?: RequestInit) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
}

const jsonResponse = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createHighScoreStore with an endpoint', () => {
  it('loads the table', async () => {
    const fetchFn = fakeFetch(jsonResponse({ highScores: { Ann: 300 } }));

    await expect(createHighScoreStore(URL, fetchFn).getHighScores()).resolves.toEqual({ Ann: 300 });
    expect(fetchFn).toHaveBeenCalledWith(URL, expect.anything());
  });

  it.each([
    ['a network error', new Error('offline')],
    ['a server error', jsonResponse({ error: 'internal error' }, 500)],
    ['a malformed body', jsonResponse({ highScores: { Ann: 'lots' } })],
  ])('returns null on %s', async (_label, response) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(createHighScoreStore(URL, fakeFetch(response)).getHighScores()).resolves.toBeNull();
  });

  it('posts one score, not the whole table', async () => {
    const fetchFn = fakeFetch(jsonResponse({ saved: { name: 'Ann', score: 900 } }));

    await createHighScoreStore(URL, fetchFn).saveHighScore(' Ann ', 900);

    expect(fetchFn).toHaveBeenCalledOnce();
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(URL);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ name: 'Ann', score: 900 });
  });

  it('does not send a score the server would refuse', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchFn = fakeFetch(jsonResponse({}));

    await createHighScoreStore(URL, fetchFn).saveHighScore('<b>', 900);

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('does not throw when saving fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      createHighScoreStore(URL, fakeFetch(new Error('offline'))).saveHighScore('Ann', 900),
    ).resolves.toBeUndefined();
  });
});

describe('createHighScoreStore without an endpoint', () => {
  it.each([undefined, ''])('has no table and sends nothing (url %j)', async (url) => {
    const fetchFn = fakeFetch(jsonResponse({}));
    const store = createHighScoreStore(url, fetchFn);

    await expect(store.getHighScores()).resolves.toBeNull();
    await store.saveHighScore('Ann', 900);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
