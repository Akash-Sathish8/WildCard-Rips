import { describe, expect, it } from 'vitest';
import { EdgeCounts } from '../deploy/src/edge-counts';

describe("the Worker's own 429s and 503s", () => {
  const t0 = Date.parse('2026-12-20T18:04:00.000Z');

  it('are written as one [edge] line per minute that had any, once the minute is over', () => {
    const lines: string[] = [];
    const counts = new EdgeCounts((l) => lines.push(l));
    counts.roll(t0);
    counts.rateLimited('catalog', t0 + 1_000);
    counts.rateLimited('catalog', t0 + 2_000);
    counts.rateLimited('email', t0 + 3_000);
    counts.busy(t0 + 59_999);
    counts.roll(t0 + 59_999);
    expect(lines).toEqual([]);
    // The first request of the next minute writes the last one's line.
    counts.roll(t0 + 60_000);
    expect(lines).toEqual(['[edge] {"minute":"2026-12-20T18:04Z","s429":{"email":1,"catalog":2,"general":0},"s503":1}']);
    // A quiet minute writes nothing.
    counts.roll(t0 + 125_000);
    expect(lines).toHaveLength(1);
  });

  it('a minute counted after a gap is still named by its own minute', () => {
    const lines: string[] = [];
    const counts = new EdgeCounts((l) => lines.push(l));
    counts.busy(t0);
    counts.busy(t0 + 10 * 60_000);
    expect(lines).toEqual(['[edge] {"minute":"2026-12-20T18:04Z","s429":{"email":0,"catalog":0,"general":0},"s503":1}']);
    counts.roll(t0 + 11 * 60_000);
    expect(lines[1]).toBe('[edge] {"minute":"2026-12-20T18:14Z","s429":{"email":0,"catalog":0,"general":0},"s503":1}');
  });
});
