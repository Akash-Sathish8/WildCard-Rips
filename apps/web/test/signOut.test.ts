import { describe, expect, it } from 'vitest';
import { confirmSignOut } from '../src/lib/signOut';

describe('signing out', () => {
  const noWait = async () => {};

  it('counts only once the server confirms, trying again after a dropped request', async () => {
    let calls = 0;
    const flaky = async () => {
      calls++;
      if (calls < 3) throw new TypeError('Load failed');
    };
    expect(await confirmSignOut(flaky, noWait)).toBe(true);
    expect(calls).toBe(3);
  });

  it('says it failed when the server never answers: the screen must not claim signed out', async () => {
    let calls = 0;
    const down = async () => {
      calls++;
      throw new Error('503');
    };
    expect(await confirmSignOut(down, noWait)).toBe(false);
    expect(calls).toBe(3);
  });
});
