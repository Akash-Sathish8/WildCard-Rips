import { describe, expect, it } from 'vitest';
import { clearCodeStep, readCodeStep, readTypedEmail, saveCodeStep, saveTypedEmail } from '../src/features/auth/codeStep';

const store = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

describe('the code step survives a reload', () => {
  it('for as long as a code lasts', () => {
    const s = store();
    saveCodeStep(s, 'a@b.co', 1_000);
    expect(readCodeStep(s, 1_000 + 9 * 60_000)).toBe('a@b.co');
    expect(readCodeStep(s, 1_000 + 11 * 60_000)).toBeNull();
  });
  it('and not after it is cleared, or from junk', () => {
    const s = store();
    saveCodeStep(s, 'a@b.co', 1_000);
    clearCodeStep(s);
    expect(readCodeStep(s, 1_000)).toBeNull();
    s.setItem('rip.codeStep', '{nope');
    expect(readCodeStep(s)).toBeNull();
  });
});

it('an email kept while Google has the tab is apart from the code step', () => {
  const s = store();
  saveTypedEmail(s, 'a@b.co', 1_000);
  expect(readCodeStep(s, 1_000)).toBeNull();
  expect(readTypedEmail(s, 1_000)).toBe('a@b.co');
  expect(readTypedEmail(s, 1_000 + 11 * 60_000)).toBeNull();
});
