import { z } from 'zod';
import { BOARD_HEIGHT, BOARD_WIDTH, CHARGE_KINDS } from '../rules/cells';
import { BANK_SIZE, LANDING_CHARGES, MAX_CHARGES_PER_LOCK, MAX_INCOMING_CHARGES } from '../rules/charges';
import { MAX_INCOMING_ROWS } from '../rules/rubble';
import { boardRowsSchema } from './boardRows';
import { isRoomCode } from './roomCode';

/**
 * The Rubble Rumble message protocol (ADR 0003): JSON over one WebSocket per player. The zod
 * schemas are the source of truth and the types are inferred from them, so the page and the room
 * server cannot disagree about a shape. The first message a client sends carries
 * `protocolVersion`, and the shapes of `createRoom`, `joinRoom` and `error` never change, so an old
 * client always gets a clean `protocolMismatch`. Later slices add messages; bump the version when
 * a change would break a client that is already deployed.
 *
 * Version 2 (charges, #25): `fireCharge` and `cycleBank`, `bankChanged`, the charge effects in
 * `lockAccepted`, and the waiting charges in `incoming`.
 *
 * Version 3 (tactic and defence charges, #26): the `sweep` and `settle` effects, Sweep and Settle in
 * `incoming`, `echoChanged` and `leechMissed`.
 *
 * Version 4 (reconnects and limits, #27): `rejoinRoom` and `leave`, the `reconnectToken` in
 * `welcome`, `connected` in each player, `roundSnapshot`, `forcedLock`, the `tooSoon` lock
 * rejection and the `rateLimited` error.
 */
export const PROTOCOL_VERSION = 4;

/**
 * Longest message either side accepts, in UTF-16 code units. The largest message, a full
 * `roomState` whose names JSON must escape, is under 700; the largest `lockAccepted` is under 600, and a
 * `lockRejected` with its board under 400.
 */
export const MAX_MESSAGE_LENGTH = 1024;

export const MAX_PLAYER_NAME_LENGTH = 16;
/** Seats 1 to 6: a room holds at most 6 players. */
export const SEATS = [1, 2, 3, 4, 5, 6] as const;
export const MAX_SEATS = SEATS.length;

/** How long the countdown before a round runs, in milliseconds. The page runs it from `roundStarting`. */
export const COUNTDOWN_MS = 3000;

/**
 * How long a dropped player in a round has to rejoin before they are knocked out of it. They keep
 * their seat and tally until `LOBBY_GRACE_MS` from the drop.
 */
export const IN_ROUND_GRACE_MS = 30_000;
/** How long a dropped player keeps their seat without rejoining. */
export const LOBBY_GRACE_MS = 120_000;

/**
 * The heartbeat: the page sends the text `PING_TEXT` every `PING_INTERVAL_MS` and the room server
 * answers `PONG_TEXT` without waking (the Hibernation API's auto-response). Neither is JSON, so
 * neither is a protocol message.
 */
export const PING_TEXT = 'ping';
export const PONG_TEXT = 'pong';
export const PING_INTERVAL_MS = 20_000;

/**
 * The WebSocket close code the server uses when another connection took this socket's seat with
 * its reconnect token (a second tab, say). The page should not try to rejoin after it.
 */
export const REPLACED_CLOSE_CODE = 4000;

export const ERROR_CODES = [
  'invalidMessage',
  'protocolMismatch',
  'roomNotFound',
  'roomFull',
  // A seated player asked for something only the host may do.
  'notHost',
  // The host asked to start a round, but the room is not in the lobby, has fewer than 2 players, or
  // someone is not ready.
  'cannotStart',
  // Too many messages, connections or failed joins: the server closes the socket after it.
  'rateLimited',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * The codes the page treats as the end of its connection. `protocolMismatch`, `roomNotFound` and
 * `roomFull` only come before a seat is held, and the server closes the socket after them.
 * `invalidMessage` can also reach a seated socket. The server closes it after a binary frame or one
 * over `MAX_MESSAGE_LENGTH`, and keeps it open otherwise, but the page treats it as closing and
 * leaves, which frees the seat. After `rateLimited` the server closes the socket, and a seated player
 * keeps their seat for the grace time. `notHost` and `cannotStart` leave the player in the room.
 */
export const CLOSING_ERROR_CODES = [
  'invalidMessage',
  'protocolMismatch',
  'roomNotFound',
  'roomFull',
  'rateLimited',
] as const;

/** True for an error the page treats as ending the connection; any other error leaves the player in the room. */
export const isClosingError = (code: ErrorCode): boolean => CLOSING_ERROR_CODES.some((closing) => closing === code);

const seatSchema = z.literal(SEATS);
export type Seat = z.output<typeof seatSchema>;

/**
 * Why the server turned down a lock. The first four are the names of `PlacementRejection` in
 * `rules/placement.ts`; `tooSoon` is a lock during the countdown, or sooner after its piece spawned
 * than any player could.
 */
export const LOCK_REJECTIONS = ['wrongPiece', 'doesNotFit', 'notResting', 'unreachable', 'tooSoon'] as const;
export type LockRejection = (typeof LOCK_REJECTIONS)[number];

/** `lobby` between rounds; `playing` from `roundStarting` (countdown included) until `roundOver`. */
export const ROOM_PHASES = ['lobby', 'playing'] as const;
export type RoomPhase = (typeof ROOM_PHASES)[number];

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

/** 128 random bits in base64url without padding: 22 characters. */
const reconnectTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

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

/**
 * Take back the seat this token was given for, after a lost connection (or from a second tab, whose
 * connection then replaces the first). Sent first on a socket to the join route. A wrong or expired
 * token is `roomNotFound`.
 */
const rejoinRoomSchema = z.object({
  type: z.literal('rejoinRoom'),
  protocolVersion: z.int(),
  roomCode: roomCodeSchema,
  reconnectToken: reconnectTokenSchema,
});

/** The player leaves the room: the seat is freed at once, and the server closes the socket. */
const leaveSchema = z.object({ type: z.literal('leave') });

/** Seated players only, at any time. The flag is cleared for everyone when a round starts. */
const setReadySchema = z.object({ type: z.literal('setReady'), ready: z.boolean() });

/** Host only, in the lobby, with at least 2 players and every one of them ready. */
const startRoundSchema = z.object({ type: z.literal('startRound') });

/**
 * One placement (ADR 0003): the piece at `pieceIndex` in the round's bag, locked at this rotation
 * and top-left position. The server checks it with `checkPlacement`.
 */
const lockSchema = z.object({
  type: z.literal('lock'),
  pieceIndex: z.int().nonnegative(),
  rotation: z.literal([0, 1, 2, 3]),
  row: z.int(),
  col: z.int(),
});

/**
 * Aim at another player in the round. The server ignores a seat that is not in the round, or is the
 * sender's own, and answers a real change with `aimChanged`.
 */
const aimSchema = z.object({ type: z.literal('aim'), seat: seatSchema });

/**
 * Fire the front charge of the bank at the aim or on yourself. The server ignores it when the bank is
 * empty, or when the charge does nothing fired that way (`FIRED_AT` in `rules/charges.ts`): it stays
 * in the bank.
 */
const fireChargeSchema = z.object({ type: z.literal('fireCharge'), at: z.enum(['aim', 'self']) });

/** Move the front charge of the bank to the back. */
const cycleBankSchema = z.object({ type: z.literal('cycleBank') });

export const clientMessageSchema = z.discriminatedUnion('type', [
  createRoomSchema,
  joinRoomSchema,
  rejoinRoomSchema,
  leaveSchema,
  setReadySchema,
  startRoundSchema,
  lockSchema,
  aimSchema,
  fireChargeSchema,
  cycleBankSchema,
]);
export type ClientMessage = z.output<typeof clientMessageSchema>;

const playerSummarySchema = z
  .object({
    seat: seatSchema,
    name: playerNameSchema,
    ready: z.boolean(),
    /** Round wins in this room. */
    tally: z.int().nonnegative(),
    /** Still playing the current round: false in the lobby, once knocked out, and for a late joiner. */
    inRound: z.boolean(),
    /** False while the player's connection is lost and their seat waits for them to rejoin. */
    connected: z.boolean(),
  })
  .readonly();
export type PlayerSummary = z.output<typeof playerSummarySchema>;

/**
 * The socket holds `seat`. `reconnectToken` takes the seat back with `rejoinRoom` after a lost
 * connection; every `welcome` brings a new one and the old one stops working.
 */
const welcomeSchema = z
  .object({
    type: z.literal('welcome'),
    roomCode: roomCodeSchema,
    seat: seatSchema,
    reconnectToken: reconnectTokenSchema,
  })
  .readonly();

/** Who is in the room, sent to every player whenever it changes. Players are in seat order. */
const roomStateSchema = z
  .object({
    type: z.literal('roomState'),
    roomCode: roomCodeSchema,
    hostSeat: seatSchema,
    phase: z.enum(ROOM_PHASES),
    players: z.array(playerSummarySchema).max(MAX_SEATS).readonly(),
  })
  .readonly();

/**
 * A round begins: every player in it starts from an empty board with the piece sequence from `seed`
 * (`pieceAt`) once `countdownMs` has passed on their own clock.
 */
const roundStartingSchema = z
  .object({
    type: z.literal('roundStarting'),
    seed: z.int().min(0).max(0xffff_ffff),
    countdownMs: z.int().nonnegative(),
  })
  .readonly();

/**
 * The player's incoming landed as rubble rows, one gap column each, picked by the server. They are
 * pushed up from the bottom with `addRubbleRows` (`rules/rubble.ts`), the first column on the highest row.
 */
const rubbleRowsSchema = z
  .object({
    kind: z.literal('rubbleRows'),
    gapColumns: z
      .array(
        z
          .int()
          .min(0)
          .max(BOARD_WIDTH - 1),
      )
      .min(1)
      .max(BOARD_HEIGHT)
      .readonly(),
  })
  .readonly();

const rowSchema = z
  .int()
  .min(0)
  .max(BOARD_HEIGHT - 1);
const columnSchema = z
  .int()
  .min(0)
  .max(BOARD_WIDTH - 1);

/** The lock's line clears earned charges: each goes on the block at its square (`placeCharges`). */
const chargesPlacedSchema = z
  .object({
    kind: z.literal('chargesPlaced'),
    charges: z
      .array(z.object({ row: rowSchema, col: columnSchema, charge: z.enum(CHARGE_KINDS) }).readonly())
      .min(1)
      .max(MAX_CHARGES_PER_LOCK)
      .readonly(),
  })
  .readonly();

/** A Spike landed: rubble stacked on top of `column` (`addSpike` in `rules/attacks.ts`). */
const spikeSchema = z.object({ kind: z.literal('spike'), column: columnSchema }).readonly();

/** A Tilt landed: the stack shifted one column left (-1) or right (1) (`tiltStack` in `rules/attacks.ts`). */
const tiltSchema = z.object({ kind: z.literal('tilt'), direction: z.literal([-1, 1]) }).readonly();

/** The player's own Sweep landed: their bottom 2 rows cleared (`sweepRows` in `rules/defence.ts`). */
const sweepSchema = z.object({ kind: z.literal('sweep') }).readonly();

/** The player's own Settle landed: every block fell straight down (`settleStack` in `rules/defence.ts`). */
const settleSchema = z.object({ kind: z.literal('settle') }).readonly();

/**
 * One change the server made to the player's board after a lock, with every random choice made. The
 * page and the server both apply them with `applyEffects` (`rules/effects.ts`).
 */
const boardEffectSchema = z.discriminatedUnion('kind', [
  chargesPlacedSchema,
  rubbleRowsSchema,
  spikeSchema,
  tiltSchema,
  sweepSchema,
  settleSchema,
]);
export type BoardEffect = z.output<typeof boardEffectSchema>;

/** Effects in one `lockAccepted`: the charges placed, the incoming rows, then each waiting landing charge. */
const MAX_EFFECTS = 2 + MAX_INCOMING_CHARGES;

/**
 * The server took the lock of `pieceIndex` and cleared `linesCleared` rows (more than 4 when a Spike
 * or a Settle filled rows before it). The page spawns the next
 * piece only after this reply, so that changes the server makes after a lock land first: the page
 * applies `effects` in order to its board, then spawns. Charges placed come first, then the
 * player's incoming lands: their own Sweeps and Settles, then the rows, then each Spike and Tilt, each
 * kind in the order fired.
 */
const lockAcceptedSchema = z
  .object({
    type: z.literal('lockAccepted'),
    pieceIndex: z.int().nonnegative(),
    linesCleared: z.int().min(0).max(BOARD_HEIGHT),
    effects: z.array(boardEffectSchema).max(MAX_EFFECTS).readonly(),
  })
  .readonly();

/**
 * The server's lock deadline for the player's piece passed (a hidden tab, say): it hard-dropped
 * piece `pieceIndex` from where it spawned, at this rotation and top-left position, and took it as a
 * lock. The page locks that placement in place of its falling piece, then goes on as after
 * `lockAccepted`: it applies `effects` and spawns the next piece.
 */
const forcedLockSchema = z
  .object({
    type: z.literal('forcedLock'),
    pieceIndex: z.int().nonnegative(),
    rotation: z.literal([0, 1, 2, 3]),
    row: z.int(),
    col: z.int(),
    linesCleared: z.int().min(0).max(BOARD_HEIGHT),
    effects: z.array(boardEffectSchema).max(MAX_EFFECTS).readonly(),
  })
  .readonly();

/**
 * The server turned the lock down. `board` is the server's board and `pieceIndex` the piece it
 * expects next: the page snaps to them and spawns that piece.
 */
const lockRejectedSchema = z
  .object({
    type: z.literal('lockRejected'),
    pieceIndex: z.int().nonnegative(),
    reason: z.enum(LOCK_REJECTIONS),
    board: boardRowsSchema,
  })
  .readonly();

/** Another player's board after one of their locks, for the mini boards. */
const boardChangedSchema = z
  .object({ type: z.literal('boardChanged'), seat: seatSchema, board: boardRowsSchema })
  .readonly();

/**
 * This player's aim changed: at the start of a round, after their `aim`, or because the player they
 * aimed at is out of the round. Only the player whose aim it is gets it.
 */
const aimChangedSchema = z.object({ type: z.literal('aimChanged'), seat: seatSchema }).readonly();

/**
 * What is waiting to land on this player: rubble rows (the incoming meter) and the landing charges
 * (Spike and Tilt fired at them, their own Sweep and Settle), in the order they were fired. Sent to
 * that player only, whenever it changes: an attack arrives, a line clear cancels some rows, a Shield
 * clears it, or it lands after a lock.
 */
const incomingSchema = z
  .object({
    type: z.literal('incoming'),
    rows: z.int().min(0).max(MAX_INCOMING_ROWS),
    charges: z.array(z.enum(LANDING_CHARGES)).max(MAX_INCOMING_CHARGES).readonly(),
  })
  .readonly();

/**
 * This player's bank, front charge first. Sent to that player only, whenever it changes: a lock
 * banks, a fire, a cycle, or a Leech takes or adds a charge.
 */
const bankChangedSchema = z
  .object({ type: z.literal('bankChanged'), bank: z.array(z.enum(CHARGE_KINDS)).max(BANK_SIZE).readonly() })
  .readonly();

/**
 * This player's Echo is ready (`armed`: their next line-clear attack is doubled) or was used. Sent to
 * that player only, whenever it changes.
 */
const echoChangedSchema = z.object({ type: z.literal('echoChanged'), armed: z.boolean() }).readonly();

/**
 * This player fired a Leech at an aim whose bank is empty, so the Leech stayed in their bank. Sent to
 * that player only: they cannot see the other banks.
 */
const leechMissedSchema = z.object({ type: z.literal('leechMissed') }).readonly();

/** The player's own round, as the server has it, for a player who rejoins while still in the round. */
const ownRoundSchema = z
  .object({
    /** The piece to spawn now, at the top. */
    pieceIndex: z.int().nonnegative(),
    /** Every line this player has cleared this round, counted as the page counts them (for gravity). */
    linesCleared: z.int().nonnegative(),
    board: boardRowsSchema,
    bank: z.array(z.enum(CHARGE_KINDS)).max(BANK_SIZE).readonly(),
    incoming: z.int().min(0).max(MAX_INCOMING_ROWS),
    incomingCharges: z.array(z.enum(LANDING_CHARGES)).max(MAX_INCOMING_CHARGES).readonly(),
    echo: z.boolean(),
    aim: seatSchema.nullable(),
  })
  .readonly();

/**
 * The round in progress, for a player who joins or rejoins during it, sent after `welcome` and
 * `roomState`. A `boardChanged` follows for each other player in the round, so the page can draw
 * every board. `own` is null for a player who is not in the round (a late joiner, or someone knocked
 * out): they watch until the next one. `startsInMs` is what is left of the countdown, 0 once it is over.
 */
const roundSnapshotSchema = z
  .object({
    type: z.literal('roundSnapshot'),
    seed: z.int().min(0).max(0xffff_ffff),
    startsInMs: z.int().min(0).max(COUNTDOWN_MS),
    own: ownRoundSchema.nullable(),
  })
  .readonly();

/** The round is over. `winner` is the last player standing, or null when nobody is left in it. */
const roundOverSchema = z.object({ type: z.literal('roundOver'), winner: seatSchema.nullable() }).readonly();

const errorSchema = z.object({ type: z.literal('error'), code: z.enum(ERROR_CODES) }).readonly();

export const serverMessageSchema = z.discriminatedUnion('type', [
  welcomeSchema,
  roomStateSchema,
  roundStartingSchema,
  lockAcceptedSchema,
  forcedLockSchema,
  lockRejectedSchema,
  roundSnapshotSchema,
  boardChangedSchema,
  aimChangedSchema,
  incomingSchema,
  bankChangedSchema,
  echoChangedSchema,
  leechMissedSchema,
  roundOverSchema,
  errorSchema,
]);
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
