import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bodyOf } from './body';
import { gentle } from './field';
import type { BagItem, Body, Pt } from './types';

const DIR = new URL('../../../../../three-items-bags/', import.meta.url);
const bags = readdirSync(DIR).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8')) as BagItem);

describe('bags', () => {
  it.each(bags.map((b) => [b.id, b] as const))('%s has no hole and no broken point', (_, item) => {
    for (const part of item.bag.parts.filter((p): p is Body => p.k === 'body')) {
      const g = bodyOf(part).geometry, index = g.index!.array;
      expect(Array.from(g.attributes.position!.array).every(Number.isFinite)).toBe(true);
      if (part.mouth) continue;
      // Closed: every edge of a triangle is another's, the other way round.
      const open = new Set<string>();
      for (let i = 0; i < index.length; i += 3)
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
          const [p, q] = [index[i + a]!, index[i + b]!];
          if (!open.delete(`${q} ${p}`)) open.add(`${p} ${q}`);
        }
      expect(open.size).toBe(0);
    }
  });

  it('keeps corners and straight sides of an outline', () => {
    const square: Pt[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
    const line = gentle(square);
    for (const p of square) expect(line).toContainEqual(p);
    for (const [x, y] of line) expect(Math.min(Math.abs(x), Math.abs(x - 100), Math.abs(y), Math.abs(y - 100))).toBeLessThan(1e-6);
  });
});
