import { encodeMessage, type ErrorCode } from '../../../rubble-rumble/src/protocol/messages';
import { drawRoomCode } from '../../../rubble-rumble/src/protocol/roomCode';
import { ROOM_CODE_HEADER, ROOM_INTENT_HEADER, type RoomIntent, type RoomObject } from './RoomObject';
import type { GateIntent, IpGate } from './gate/IpGate';
import { isAllowedOrigin } from './room/origin';
import { routeOf } from './room/route';

export { IpGate } from './gate/IpGate';
export { RoomObject } from './RoomObject';

export interface Env {
  readonly ROOMS: DurableObjectNamespace<RoomObject>;
  readonly GATES: DurableObjectNamespace<IpGate>;
  /** Comma-separated origins the page may connect from. */
  readonly ALLOWED_ORIGINS: string;
}

/** How many fresh codes to try when the drawn one already has a live room. */
const CREATE_ATTEMPTS = 8;

const POLICY_VIOLATION = 1008;
const NORMAL_CLOSURE = 1000;

/** The client IP, or `local` when there is no such header (`wrangler dev`). */
const clientIp = (request: Request): string => request.headers.get('CF-Connecting-IP') ?? 'local';

/**
 * Answers the upgrade with a real socket that says why it was refused and closes, so the page can
 * show the text instead of a bare HTTP failure.
 */
function refuse(code: ErrorCode, closeCode: number): Response {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  server.send(encodeMessage({ type: 'error', code }));
  server.close(closeCode);
  return new Response(null, { status: 101, webSocket: client });
}

const status = (code: number): Response => new Response(null, { status: code });

const randomBytes = (count: number): Uint8Array => crypto.getRandomValues(new Uint8Array(count));

function forward(env: Env, request: Request, code: string, intent: RoomIntent): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.set(ROOM_CODE_HEADER, code);
  headers.set(ROOM_INTENT_HEADER, intent);
  return env.ROOMS.getByName(code).fetch(new Request(request, { headers }));
}

/**
 * The gate is a guard against floods, not a dependency of play: if its RPC fails (an overloaded or
 * resetting object), the upgrade is let through rather than every player being locked out.
 */
async function admitted(gate: DurableObjectStub<IpGate>, intent: GateIntent): Promise<boolean> {
  try {
    return await gate.admit(intent);
  } catch {
    return true;
  }
}

/** A join that reached no room counts against the IP's failed joins, then the page is told. */
async function roomNotFound(gate: DurableObjectStub<IpGate>): Promise<Response> {
  try {
    await gate.recordFailedJoin();
  } catch {
    // Fails open too: the join just goes uncounted.
  }
  return refuse('roomNotFound', NORMAL_CLOSURE);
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
    const intent: GateIntent = route.kind === 'create' ? 'create' : 'join';
    const gate = env.GATES.getByName(clientIp(request));
    if (!(await admitted(gate, intent))) {
      return refuse('rateLimited', POLICY_VIOLATION);
    }
    if (route.kind === 'create') {
      return createRoom(env, request);
    }
    const response = await forward(env, request, route.code, 'join');
    return response.status === 404 ? roomNotFound(gate) : response;
  },
} satisfies ExportedHandler<Env>;
