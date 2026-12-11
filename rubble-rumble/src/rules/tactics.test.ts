import { describe, expect, it } from 'vitest';
import { BANK_SIZE } from './charges';
import { attackRows, cancelIncoming } from './rubble';
import { applyEcho, leechBanks } from './tactics';

describe('leechBanks', () => {
  it('moves the front charge of the target to the back of the firer', () => {
    expect(leechBanks(['spike', 'tilt'], ['rubble', 'shield'])).toEqual({
      target: ['tilt'],
      firer: ['rubble', 'shield', 'spike'],
    });
  });

  it('changes nothing when the target bank is empty', () => {
    const firer = ['rubble'] as const;
    expect(leechBanks([], firer)).toEqual({ target: [], firer });
  });

  it('can take the target to an empty bank', () => {
    expect(leechBanks(['echo'], [])).toEqual({ target: [], firer: ['echo'] });
  });

  it('has room in a firer bank that lost the Leech from a full one', () => {
    const afterLeech = Array.from({ length: BANK_SIZE - 1 }, () => 'tilt' as const);
    expect(leechBanks(['sweep'], afterLeech).firer).toEqual([...afterLeech, 'sweep']);
  });

  it('does not change the banks it was given', () => {
    const target = ['spike', 'tilt'] as const;
    leechBanks(target, ['rubble']);
    expect(target).toEqual(['spike', 'tilt']);
  });
});

describe('applyEcho', () => {
  it('doubles an attack and uses Echo up', () => {
    expect(applyEcho(3, true)).toEqual({ attack: 6, ready: false });
    expect(applyEcho(1, true)).toEqual({ attack: 2, ready: false });
  });

  it('leaves Echo ready when there is no attack', () => {
    expect(applyEcho(0, true)).toEqual({ attack: 0, ready: true });
  });

  it('changes nothing when Echo is not ready', () => {
    expect(applyEcho(3, false)).toEqual({ attack: 3, ready: false });
    expect(applyEcho(0, false)).toEqual({ attack: 0, ready: false });
  });

  it('doubles first, then cancels: 4 lines with 1 incoming sends 5', () => {
    const { attack } = applyEcho(attackRows(4), true);
    expect(cancelIncoming(attack, 1)).toEqual({ incoming: 0, sent: 5 });
  });

  it('doubles first, then cancels: 2 lines with 2 incoming sends 0 and Echo is used', () => {
    const echoed = applyEcho(attackRows(2), true);
    expect(echoed.ready).toBe(false);
    expect(cancelIncoming(echoed.attack, 2)).toEqual({ incoming: 0, sent: 0 });
  });

  it('a single line makes no attack, so Echo waits', () => {
    expect(applyEcho(attackRows(1), true)).toEqual({ attack: 0, ready: true });
  });
});
