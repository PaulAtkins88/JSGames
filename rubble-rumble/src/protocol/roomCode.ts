/**
 * Join codes: 4 characters from 32 that cannot be misread (no 0, O, 1 or I), as in the squash game.
 * The page and the room server both import this, so a code the page accepts is one the server can hold.
 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;

const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export const isRoomCode = (text: string): boolean => ROOM_CODE_PATTERN.test(text);

/** A typed or linked code as the server expects it (trimmed, upper case), or null when it cannot be one. */
export function normaliseRoomCode(text: string): string | null {
  const code = text.trim().toUpperCase();
  return isRoomCode(code) ? code : null;
}

/**
 * A code drawn from `randomBytes`, which the server passes as a crypto random source and tests
 * pass as fixed bytes. The alphabet has 32 characters, so `byte % 32` is unbiased.
 */
export function drawRoomCode(randomBytes: (count: number) => Uint8Array): string {
  return Array.from(randomBytes(ROOM_CODE_LENGTH), (byte) => ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length]).join(
    '',
  );
}
