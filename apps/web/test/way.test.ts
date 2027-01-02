import { describe, expect, it } from 'vitest';
import { readWay, rememberKnown, saveWay, usualWay } from '../src/features/auth/way';

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const broken = {
  getItem: () => { throw new Error('off'); },
  setItem: () => { throw new Error('off'); },
  removeItem: () => { throw new Error('off'); },
};

describe('create an account or sign in', () => {
  it('opens on a new account until this browser has been signed in', () => {
    const s = store();
    expect(usualWay(s)).toBe('signup');
    rememberKnown(s);
    expect(usualWay(s)).toBe('signin');
  });

  it('keeps the way under way for a reload, and only a real one', () => {
    const s = store();
    expect(readWay(s)).toBeNull();
    saveWay('signin', s);
    expect(readWay(s)).toBe('signin');
    saveWay(null, s);
    expect(readWay(s)).toBeNull();
    s.setItem('rip.gate.way', 'nonsense');
    expect(readWay(s)).toBeNull();
  });

  it('works with storage off', () => {
    expect(usualWay(broken)).toBe('signup');
    expect(readWay(broken)).toBeNull();
    expect(() => { rememberKnown(broken); saveWay('signin', broken); saveWay(null, broken); }).not.toThrow();
  });
});
