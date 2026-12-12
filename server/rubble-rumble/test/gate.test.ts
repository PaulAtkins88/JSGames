import { resolve } from 'node:path';
import { unstable_startWorker as startWorker } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** The per-IP connection limit, end to end through the Worker and its IpGate (no IP header: `local`). */

const WRANGLER_CONFIG = resolve(import.meta.dirname, '../wrangler.jsonc');
const LOCAL_SITE = 'http://localhost:5173';
const WORKER_START_TIMEOUT_MS = 90_000;
const BURST = 20;

describe('the per-IP connection limit', () => {
  let worker: Awaited<ReturnType<typeof startWorker>>;

  beforeAll(async () => {
    process.env.WRANGLER_SEND_METRICS = 'false';
    worker = await startWorker({
      config: WRANGLER_CONFIG,
      dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: 'error' },
    });
    await worker.ready;
  }, WORKER_START_TIMEOUT_MS);

  afterAll(async () => {
    await worker.dispose();
  });

  const openRoom = async (): Promise<NonNullable<Awaited<ReturnType<typeof worker.fetch>>['webSocket']>> => {
    const response = await worker.fetch('http://localhost/rooms/new', {
      headers: { Upgrade: 'websocket', Origin: LOCAL_SITE },
    });
    expect(response.status).toBe(101);
    const socket = response.webSocket;
    if (!socket) {
      throw new Error('the upgrade gave no socket');
    }
    socket.accept();
    return socket;
  };

  it('answers the call past the burst with a rateLimited error, not a bare refusal', async () => {
    for (let i = 0; i < BURST; i += 1) {
      (await openRoom()).close();
    }
    const refused = await openRoom();
    const message = await new Promise<string>((done) =>
      refused.addEventListener('message', (e) => done(String(e.data))),
    );
    expect(JSON.parse(message)).toEqual({ type: 'error', code: 'rateLimited' });
  });
});
