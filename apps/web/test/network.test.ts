import { describe, expect, it } from 'vitest';
import { holdBackHeavy, holdBackPrefetch } from '../src/lib/network';

describe('holding back photos nobody asked for yet', () => {
  it('Data Saver, or 3G and slower: hold back', () => {
    expect(holdBackPrefetch({ connection: { saveData: true, effectiveType: '4g' } })).toBe(true);
    expect(holdBackPrefetch({ connection: { effectiveType: '3g' } })).toBe(true);
    expect(holdBackPrefetch({ connection: { effectiveType: '2g' } })).toBe(true);
    expect(holdBackPrefetch({ connection: { effectiveType: 'slow-2g' } })).toBe(true);
  });
  it('a good connection, or a browser that does not say (Safari): warm as before', () => {
    expect(holdBackPrefetch({ connection: { saveData: false, effectiveType: '4g' } })).toBe(false);
    expect(holdBackPrefetch({})).toBe(false);
  });
});

describe('holdBackHeavy', () => {
  it('also holds back on a slow line Chrome calls 4g, and not where the browser says nothing', () => {
    expect(holdBackHeavy({ connection: { effectiveType: '4g', downlink: 1.6 } })).toBe(true);
    expect(holdBackHeavy({ connection: { effectiveType: '4g', downlink: 10 } })).toBe(false);
    expect(holdBackHeavy({ connection: { saveData: true, downlink: 10 } })).toBe(true);
    expect(holdBackHeavy({})).toBe(false);
  });
});
