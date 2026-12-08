import { resolve } from 'node:path';
import { unstable_readConfig as readConfig, unstable_startWorker as startWorker } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Which pages may open a room. The deployed Worker takes its origins from wrangler.jsonc; under
 * `wrangler dev` the committed `.dev.vars` swaps in the local Vite server instead.
 */

const WRANGLER_CONFIG = resolve(import.meta.dirname, '../wrangler.jsonc');
const LIVE_SITE = 'https://games.paulatkins.com.au';
const LOCAL_SITE = 'http://localhost:5173';
const WORKER_START_TIMEOUT_MS = 90_000;

describe('the deployed room server', () => {
  it('allows only the live site', () => {
    expect(readConfig({ config: WRANGLER_CONFIG }).vars).toEqual({ ALLOWED_ORIGINS: LIVE_SITE });
  });
});

describe('the room server under wrangler dev', () => {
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

  const openRoom = async (origin: string): Promise<number> => {
    const response = await worker.fetch('http://localhost/rooms/new', {
      headers: { Upgrade: 'websocket', Origin: origin },
    });
    response.webSocket?.accept();
    response.webSocket?.close();
    return response.status;
  };

  it('accepts the local Vite server', async () => {
    expect(await openRoom(LOCAL_SITE)).toBe(101);
  });

  it('refuses every other origin, the live site included', async () => {
    expect(await openRoom(LIVE_SITE)).toBe(403);
    expect(await openRoom('http://localhost:5174')).toBe(403);
    expect(await openRoom('https://evil.example')).toBe(403);
  });
});
