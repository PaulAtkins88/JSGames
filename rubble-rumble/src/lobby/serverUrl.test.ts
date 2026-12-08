import { describe, expect, it } from 'vitest';
import { LOCAL_ROOM_SERVER_URL, roomServerUrl } from './serverUrl';

const DEPLOYED = 'wss://rubble-rumble.example.workers.dev';

describe('roomServerUrl', () => {
  it('always uses the local room server in dev, even when a deployed URL is set', () => {
    expect(roomServerUrl(true, undefined)).toBe(LOCAL_ROOM_SERVER_URL);
    expect(roomServerUrl(true, DEPLOYED)).toBe(LOCAL_ROOM_SERVER_URL);
  });

  it('uses the configured wss URL in a production build', () => {
    expect(roomServerUrl(false, DEPLOYED)).toBe(DEPLOYED);
    expect(roomServerUrl(false, ` ${DEPLOYED}/ `)).toBe(DEPLOYED);
  });

  it('turns the https URL the Cloudflare dashboard shows into wss', () => {
    expect(roomServerUrl(false, 'https://rubble-rumble.example.workers.dev')).toBe(DEPLOYED);
  });

  it('has no room server in a production build without a usable URL', () => {
    expect(roomServerUrl(false, undefined)).toBeNull();
    expect(roomServerUrl(false, '')).toBeNull();
    expect(roomServerUrl(false, 'ws://rubble-rumble.example.workers.dev')).toBeNull();
    expect(roomServerUrl(false, 'http://rubble-rumble.example.workers.dev')).toBeNull();
  });
});
