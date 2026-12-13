import { describe, expect, it } from 'vitest';
import { EDGE_FRESH_SECONDS, EDGE_KEEP_SECONDS, edgeCopyState } from '../deploy/src/edge-cache';

describe('the edge copy of a signed-out catalog answer', () => {
  const stored = 1_800_000_000_000;

  it('is served as is while fresh', () => {
    expect(edgeCopyState(String(stored), stored)).toBe('fresh');
    expect(edgeCopyState(String(stored), stored + EDGE_FRESH_SECONDS * 1000)).toBe('fresh');
  });

  it('past fresh is still served, and replaced behind the answer', () => {
    expect(edgeCopyState(String(stored), stored + EDGE_FRESH_SECONDS * 1000 + 1)).toBe('stale');
    expect(edgeCopyState(String(stored), stored + (EDGE_KEEP_SECONDS - 1) * 1000)).toBe('stale');
  });

  it('a copy with no readable time is replaced', () => {
    expect(edgeCopyState(null, stored)).toBe('stale');
    expect(edgeCopyState('soon', stored)).toBe('stale');
  });

  it('is kept longer than it is fresh, but not for long', () => {
    expect(EDGE_KEEP_SECONDS).toBeGreaterThan(EDGE_FRESH_SECONDS);
    expect(EDGE_KEEP_SECONDS).toBeLessThanOrEqual(60);
  });
});
