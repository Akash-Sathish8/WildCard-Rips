import { describe, expect, it } from 'vitest';
import { clearGate, markReturning, readReturn, saveGate } from '../src/features/auth/gateReturn';

const T = 1_800_000_000_000;
const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const rip = { reason: 'rip', path: '/packs/minis' } as const;

describe('what a sign-in was for', () => {
  it('comes back once Google has signed them in, on the same page', () => {
    const s = store();
    saveGate(s, rip, T);
    markReturning(s, T + 60_000);
    expect(readReturn(s, '/packs/minis', false, T + 61_000)).toEqual(rip);
    expect(readReturn(s, '/packs/king', false, T + 61_000)).toBeNull();
  });
  it('is not taken from a plain reload, only from one that opens the sheet again', () => {
    const s = store();
    saveGate(s, rip, T);
    expect(readReturn(s, '/packs/minis', false, T + 1_000)).toBeNull();
    expect(readReturn(s, '/packs/minis', true, T + 1_000)).toEqual(rip);
  });
  it('is gone once the sheet is closed, or after ten minutes', () => {
    const s = store();
    saveGate(s, rip, T);
    markReturning(s, T);
    expect(readReturn(s, '/packs/minis', false, T + 11 * 60_000)).toBeNull();
    clearGate(s);
    expect(readReturn(s, '/packs/minis', false, T)).toBeNull();
    markReturning(s, T);
    expect(readReturn(s, '/packs/minis', true, T)).toBeNull();
  });
  it('is nothing from anything it did not write', () => {
    for (const bad of ['', 'x', 'null', '{}', '{"reason":"charge","path":"/packs/minis","at":1800000000000}', '[]']) {
      const s = store();
      s.setItem('rip.gate', bad);
      expect(readReturn(s, '/packs/minis', true, T)).toBeNull();
    }
  });
});
