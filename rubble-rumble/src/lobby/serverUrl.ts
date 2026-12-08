/** Where the local room server listens under `npm run dev:rubble-server`. */
export const LOCAL_ROOM_SERVER_URL = 'ws://localhost:8787';

/**
 * The room server the lobby talks to, or null when there is none. A dev server always uses the
 * local room server, so a local run never reaches the deployed one, even if a `.env` file names
 * it. A production build uses `configured` (`VITE_RUBBLE_RUMBLE_URL`): a `wss://` URL as it is,
 * or the Worker's `https://` URL as the Cloudflare dashboard shows it, turned into `wss://`.
 */
export function roomServerUrl(dev: boolean, configured: string | undefined): string | null {
  if (dev) {
    return LOCAL_ROOM_SERVER_URL;
  }
  const url = (configured?.trim().replace(/\/+$/, '') ?? '').replace(/^https:\/\//, 'wss://');
  return url.startsWith('wss://') ? url : null;
}

export const ROOM_SERVER_URL: string | null = roomServerUrl(
  import.meta.env.DEV,
  import.meta.env.VITE_RUBBLE_RUMBLE_URL,
);
