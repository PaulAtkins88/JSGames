import { describe, expect, it, vi } from 'vitest';
import type { ScoreSubmission } from '../../../tetris/src/highScoreRules';
import { handleRequest, MAX_BODY_BYTES, type ScoreStore } from './api';

/** Keeps the best score per name, as the DynamoDB store does. */
class InMemoryScoreStore implements ScoreStore {
  readonly scores = new Map<string, number>();

  async list(): Promise<readonly ScoreSubmission[]> {
    return [...this.scores].map(([name, score]) => ({ name, score }));
  }

  async submit({ name, score }: ScoreSubmission): Promise<void> {
    this.scores.set(name, Math.max(score, this.scores.get(name) ?? 0));
  }
}

const post = (body: string | null) => ({ method: 'POST', body });
const get = { method: 'GET', body: null };

describe('handleRequest', () => {
  it('returns the table, highest first', async () => {
    const store = new InMemoryScoreStore();
    store.scores.set('Ann', 300).set('Bob', 900);

    const response = await handleRequest(get, store);

    expect(response.statusCode).toBe(200);
    expect(Object.entries(JSON.parse(response.body).highScores)).toEqual([
      ['Bob', 900],
      ['Ann', 300],
    ]);
  });

  it('saves one valid score with a tidied name', async () => {
    const store = new InMemoryScoreStore();

    const response = await handleRequest(post(JSON.stringify({ name: '  Paul   A ', score: 1250 })), store);

    expect(response.statusCode).toBe(200);
    expect([...store.scores]).toEqual([['Paul A', 1250]]);
  });

  it('keeps the higher score when a name submits again', async () => {
    const store = new InMemoryScoreStore();
    await handleRequest(post(JSON.stringify({ name: 'Ann', score: 900 })), store);

    await handleRequest(post(JSON.stringify({ name: 'Ann', score: 100 })), store);

    expect(store.scores.get('Ann')).toBe(900);
  });

  it.each([
    ['no body', null],
    ['not JSON', '{oops'],
    ['a JSON array', '[1, 2]'],
    ['a missing score', JSON.stringify({ name: 'Ann' })],
    ['a score as a string', JSON.stringify({ name: 'Ann', score: '900' })],
    ['a score that is not a multiple of 50', JSON.stringify({ name: 'Ann', score: 975 })],
    ['a score above the cap', JSON.stringify({ name: 'Ann', score: 50_000_000 })],
    ['markup in the name', JSON.stringify({ name: '<b>Ann</b>', score: 900 })],
  ])('rejects %s with 400 and saves nothing', async (_label, body) => {
    const store = new InMemoryScoreStore();

    const response = await handleRequest(post(body), store);

    expect(response.statusCode).toBe(400);
    expect(store.scores.size).toBe(0);
  });

  it('rejects a body over the size limit with 413', async () => {
    const store = new InMemoryScoreStore();
    const body = JSON.stringify({ name: 'Ann', score: 900, padding: 'x'.repeat(MAX_BODY_BYTES) });

    const response = await handleRequest(post(body), store);

    expect(response.statusCode).toBe(413);
    expect(store.scores.size).toBe(0);
  });

  it.each(['PUT', 'DELETE', 'PATCH'])('refuses %s, so nothing can replace or clear the table', async (method) => {
    const store = new InMemoryScoreStore();
    store.scores.set('Ann', 900);

    const response = await handleRequest({ method, body: '{}' }, store);

    expect(response.statusCode).toBe(405);
    expect(response.headers['allow']).toBe('GET, POST');
    expect(store.scores.get('Ann')).toBe(900);
  });

  it('answers 500 without details when the store fails', async () => {
    const store = new InMemoryScoreStore();
    vi.spyOn(store, 'list').mockRejectedValue(new Error('table missing'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await handleRequest(get, store);

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('table missing');
  });
});
