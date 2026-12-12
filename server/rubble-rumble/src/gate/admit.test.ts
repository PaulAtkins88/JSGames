import { describe, expect, it } from 'vitest';
import { CONNECTION_BUCKET, admit, type GateState } from './admit';
import { MAX_FAILED_JOINS, noFailedJoins } from './failedJoins';

const NOW = 1_000_000;

const exhausted: GateState = { connections: null, failedJoins: { startedAt: NOW, failures: MAX_FAILED_JOINS } };

describe('admit', () => {
  it('admits an IP with no history, and takes a connection token', () => {
    const result = admit({ connections: null, failedJoins: noFailedJoins }, 'join', NOW);
    expect(result.admitted).toBe(true);
    expect(result.state.connections?.tokens).toBe(CONNECTION_BUCKET.burst - 1);
  });

  it('refuses a join once failed joins are exhausted, though connection tokens are left', () => {
    const result = admit(exhausted, 'join', NOW + 1000);
    expect(result.admitted).toBe(false);
    // The refusal costs no connection token.
    expect(result.state).toBe(exhausted);
  });

  it('still admits a create once failed joins are exhausted', () => {
    expect(admit(exhausted, 'create', NOW + 1000).admitted).toBe(true);
  });

  it('admits a join again once the failed-join window has ended', () => {
    expect(admit(exhausted, 'join', NOW + 10 * 60_000).admitted).toBe(true);
  });

  it('refuses any upgrade when the connection tokens run out', () => {
    let state: GateState = { connections: null, failedJoins: noFailedJoins };
    for (let upgrade = 0; upgrade < CONNECTION_BUCKET.burst; upgrade += 1) {
      state = admit(state, 'create', NOW).state;
    }
    expect(admit(state, 'create', NOW).admitted).toBe(false);
    expect(admit(state, 'join', NOW).admitted).toBe(false);
  });
});
