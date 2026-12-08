import { normaliseRoomCode } from '../../../../rubble-rumble/src/protocol/roomCode';

/** What a request path asks the Worker for. */
export type Route =
  { readonly kind: 'create' } | { readonly kind: 'join'; readonly code: string } | { readonly kind: 'notFound' };

const ROOM_PATH = /^\/rooms\/([^/]+)$/;

/** `/rooms/new` creates a room; `/rooms/<code>` joins one. Anything else, a bad code included, is not found. */
export function routeOf(pathname: string): Route {
  const segment = ROOM_PATH.exec(pathname)?.[1];
  if (segment === undefined) {
    return { kind: 'notFound' };
  }
  if (segment === 'new') {
    return { kind: 'create' };
  }
  const code = normaliseRoomCode(segment);
  return code === null ? { kind: 'notFound' } : { kind: 'join', code };
}
