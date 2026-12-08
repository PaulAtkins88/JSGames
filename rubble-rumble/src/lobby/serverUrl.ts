/**
 * The room server the lobby talks to. Only a local `npm run dev:rubble-server` in dev; a production
 * build has no server, so online rooms stay off. The production URL comes from
 * `VITE_RUBBLE_RUMBLE_URL` in #23. Local runs must never reach a deployed server.
 */
export const ROOM_SERVER_URL: string | null = import.meta.env.DEV ? 'ws://localhost:8787' : null;
