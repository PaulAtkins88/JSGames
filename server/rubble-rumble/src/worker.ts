import { drawRoomCode } from '../../../rubble-rumble/src/protocol/roomCode';
import { ROOM_CODE_HEADER, ROOM_INTENT_HEADER, type RoomIntent, type RoomObject } from './RoomObject';
import { isAllowedOrigin } from './room/origin';
import { routeOf } from './room/route';

export { RoomObject } from './RoomObject';

export interface Env {
  readonly ROOMS: DurableObjectNamespace<RoomObject>;
  /** Comma-separated origins the page may connect from. */
  readonly ALLOWED_ORIGINS: string;
}

/** How many fresh codes to try when the drawn one already has a live room. */
const CREATE_ATTEMPTS = 8;

const status = (code: number): Response => new Response(null, { status: code });

const randomBytes = (count: number): Uint8Array => crypto.getRandomValues(new Uint8Array(count));

function forward(env: Env, request: Request, code: string, intent: RoomIntent): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.set(ROOM_CODE_HEADER, code);
  headers.set(ROOM_INTENT_HEADER, intent);
  return env.ROOMS.getByName(code).fetch(new Request(request, { headers }));
}

async function createRoom(env: Env, request: Request): Promise<Response> {
  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt += 1) {
    const response = await forward(env, request, drawRoomCode(randomBytes), 'create');
    if (response.status !== 409) {
      return response;
    }
  }
  return status(503);
}

export default {
  async fetch(request, env): Promise<Response> {
    const route = routeOf(new URL(request.url).pathname);
    if (route.kind === 'notFound') {
      return status(404);
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return status(426);
    }
    if (!isAllowedOrigin(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) {
      return status(403);
    }
    return route.kind === 'create' ? createRoom(env, request) : forward(env, request, route.code, 'join');
  },
} satisfies ExportedHandler<Env>;
