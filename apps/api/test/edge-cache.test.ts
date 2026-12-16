import { describe, expect, it } from 'vitest';
import { EDGE_FRESH_SECONDS, EDGE_KEEP_SECONDS, EDGE_RESCUE_SECONDS, EDGE_RESCUE_WAIT_MS, REFRESH_EVERY_MS, RefreshGate, answerWithin, edgeCopyState } from '../deploy/src/edge-cache';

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

  it('past a minute is not served on its own, only when the API fails (for up to 10 minutes)', () => {
    expect(edgeCopyState(String(stored), stored + EDGE_KEEP_SECONDS * 1000 + 1)).toBe('rescue');
    expect(EDGE_RESCUE_SECONDS).toBe(600);
  });

  it('starts one refresh per copy at a time, not one per visitor', () => {
    const gate = new RefreshGate();
    const key = 'https://edge-catalog.internal/packs?__geo=US-NC&__origin=';
    expect(gate.claim(key, 0)).toBe(true);
    for (let i = 1; i < 500; i++) expect(gate.claim(key, i)).toBe(false);
    // Another pack refreshes on its own.
    expect(gate.claim(`${key}x`, 1)).toBe(true);
    // Done: the next stale visitor starts the next one.
    gate.done(key);
    expect(gate.claim(key, 600)).toBe(true);
    // One that never reports back is let go.
    expect(gate.claim(key, 600 + REFRESH_EVERY_MS - 1)).toBe(false);
    expect(gate.claim(key, 600 + REFRESH_EVERY_MS)).toBe(true);
  });

  it('a copy with no readable time is replaced', () => {
    expect(edgeCopyState(null, stored)).toBe('stale');
    expect(edgeCopyState('soon', stored)).toBe('stale');
  });

  it('is kept longer than it is fresh, but not for long', () => {
    expect(EDGE_KEEP_SECONDS).toBeGreaterThan(EDGE_FRESH_SECONDS);
    expect(EDGE_KEEP_SECONDS).toBeLessThanOrEqual(60);
  });

  it('a visitor with a rescue copy waits a few seconds for the API, not its whole start', async () => {
    expect(EDGE_RESCUE_WAIT_MS).toBeLessThanOrEqual(3000);
    const starting = new Promise<string>((resolve) => setTimeout(() => resolve('late'), 200));
    expect(await answerWithin(starting, 20)).toBeNull();
    expect(await answerWithin(Promise.resolve('now'), 20)).toBe('now');
    await expect(answerWithin(Promise.reject(new Error('down')), 20)).rejects.toThrow('down');
  });
});
