/** Failed joins one IP may make in one window before every join from it is refused. */
export const MAX_FAILED_JOINS = 20;

/** The window starts at the IP's first failure; when it ends the count starts again from zero. */
export const FAILED_JOIN_WINDOW_MS = 10 * 60_000;

export interface FailedJoins {
  readonly startedAt: number;
  readonly failures: number;
}

export const noFailedJoins: FailedJoins = { startedAt: 0, failures: 0 };

const windowOpen = (state: FailedJoins, now: number): boolean =>
  state.failures > 0 && now - state.startedAt < FAILED_JOIN_WINDOW_MS;

/** True when the IP has used its whole budget in a window that has not yet ended. */
export const isExhausted = (state: FailedJoins, now: number): boolean =>
  windowOpen(state, now) && state.failures >= MAX_FAILED_JOINS;

/** Counts one failed join, opening a fresh window when none is open. */
export const recordFailedJoin = (state: FailedJoins, now: number): FailedJoins =>
  windowOpen(state, now)
    ? { startedAt: state.startedAt, failures: state.failures + 1 }
    : { startedAt: now, failures: 1 };
