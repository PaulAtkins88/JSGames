import { z } from 'zod';
import { isRoomCode } from './roomCode';

/**
 * The Rubble Rumble message protocol (ADR 0003): JSON over one WebSocket per player. The zod
 * schemas are the source of truth and the types are inferred from them, so the page and the room
 * server cannot disagree about a shape. The first message a client sends carries
 * `protocolVersion`, and the shapes of `createRoom`, `joinRoom` and `error` never change, so an old
 * client always gets a clean `protocolMismatch`. Later slices add messages; bump the version when
 * a change would break a client that is already deployed.
 */
export const PROTOCOL_VERSION = 1;

/**
 * Longest message either side accepts, in UTF-16 code units. The largest lobby message, a full
 * `roomState` whose names JSON must escape, is under 400.
 */
export const MAX_MESSAGE_LENGTH = 1024;

export const MAX_PLAYER_NAME_LENGTH = 16;
/** Seats 1 to 6: a room holds at most 6 players. */
export const SEATS = [1, 2, 3, 4, 5, 6] as const;
export const MAX_SEATS = SEATS.length;

export const ERROR_CODES = ['invalidMessage', 'protocolMismatch', 'roomNotFound', 'roomFull'] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

const seatSchema = z.literal(SEATS);
export type Seat = z.output<typeof seatSchema>;

/**
 * A name of 1 to 16 characters once trimmed, with at least one visible character, no control
 * characters, no lone surrogates, and no bidi overrides or isolates (which would show a name
 * reversed or hide the next one).
 */
export const playerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_PLAYER_NAME_LENGTH)
  .regex(/^[^\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]+$/u)
  .regex(/[^\s\p{Cf}]/u);

const roomCodeSchema = z.string().refine(isRoomCode);

const createRoomSchema = z.object({
  type: z.literal('createRoom'),
  protocolVersion: z.int(),
  playerName: playerNameSchema,
});

const joinRoomSchema = z.object({
  type: z.literal('joinRoom'),
  protocolVersion: z.int(),
  playerName: playerNameSchema,
  roomCode: roomCodeSchema,
});

export const clientMessageSchema = z.discriminatedUnion('type', [createRoomSchema, joinRoomSchema]);
export type ClientMessage = z.output<typeof clientMessageSchema>;

const playerSummarySchema = z.object({ seat: seatSchema, name: playerNameSchema }).readonly();
export type PlayerSummary = z.output<typeof playerSummarySchema>;

const welcomeSchema = z.object({ type: z.literal('welcome'), roomCode: roomCodeSchema, seat: seatSchema }).readonly();

/** Who is in the room, sent to every player whenever it changes. Players are in seat order. */
const roomStateSchema = z
  .object({
    type: z.literal('roomState'),
    roomCode: roomCodeSchema,
    hostSeat: seatSchema,
    players: z.array(playerSummarySchema).max(MAX_SEATS).readonly(),
  })
  .readonly();

const errorSchema = z.object({ type: z.literal('error'), code: z.enum(ERROR_CODES) }).readonly();

export const serverMessageSchema = z.discriminatedUnion('type', [welcomeSchema, roomStateSchema, errorSchema]);
export type ServerMessage = z.output<typeof serverMessageSchema>;

export type DecodedClientMessage =
  | { readonly ok: true; readonly message: ClientMessage }
  | { readonly ok: false; readonly code: Extract<ErrorCode, 'invalidMessage' | 'protocolMismatch'> };

function parseJson(text: string): unknown {
  if (text.length > MAX_MESSAGE_LENGTH) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const versionedSchema = z.object({ protocolVersion: z.number() });

/**
 * Reads one message from a client. A message within the size limit that carries a numeric
 * `protocolVersion` other than ours is a `protocolMismatch`, whatever else is wrong with it, so an
 * old client always learns why.
 */
export function decodeClientMessage(text: string): DecodedClientMessage {
  const json = parseJson(text);
  const versioned = versionedSchema.safeParse(json);
  if (versioned.success && versioned.data.protocolVersion !== PROTOCOL_VERSION) {
    return { ok: false, code: 'protocolMismatch' };
  }
  const parsed = clientMessageSchema.safeParse(json);
  return parsed.success ? { ok: true, message: parsed.data } : { ok: false, code: 'invalidMessage' };
}

/** Reads one message from the server, or null when it is not one this page understands. */
export function decodeServerMessage(text: string): ServerMessage | null {
  const parsed = serverMessageSchema.safeParse(parseJson(text));
  return parsed.success ? parsed.data : null;
}

export const encodeMessage = (message: ClientMessage | ServerMessage): string => JSON.stringify(message);
