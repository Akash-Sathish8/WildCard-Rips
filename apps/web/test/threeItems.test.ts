import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { printPath } from '../src/art/three/generators/printPath';
import type { Score, ThreeItem } from '../scripts/three-fit/schema';

const DIR = new URL('../three-items/', import.meta.url).pathname;
const files = readdirSync(DIR).filter((f) => f.endsWith('.json') && !f.startsWith('_'));

/** Long outlines and many small parts, measured, not padding: up to 36 KB here is about 6 KB over the wire,
 * and one item loads at a time. Only these; every other item keeps the small limit. */
const LONG = new Set([
  'valentino-uomo-born-in-roma-green-stravaganza-edt-100.json',
  'vince-camuto-vince-camuto-edp-100.json',
  'vince-camuto-amore-edp-100.json',
  'vince-camuto-fiori-edp-100.json',
]);

describe('three-items', () => {
  it('are small, well formed and carry no pictures', () => {
    expect(files.length).toBeGreaterThan(700);
    for (const f of files) {
      const text = readFileSync(DIR + f, 'utf8');
      expect(text.length, f).toBeLessThanOrEqual((LONG.has(f) ? 36 : 15) * 1024);
      expect(text, f).not.toMatch(/data:|base64/);
      const item = JSON.parse(text) as ThreeItem;
      expect(item.id + '.json').toBe(f);
      expect(item.parts.length, f).toBeGreaterThan(0);
      for (const p of [...item.parts, ...item.art]) expect(printPath(p.path), f).toMatch(/^(M-?\d[-\d ,CLlZ]*Z)+$/);
      expect(new Set(item.art.map((a) => a.color)).size, f).toBeLessThanOrEqual(12);
    }
  });

  it('each have one score', () => {
    const scores = JSON.parse(readFileSync(`${DIR}_scores.json`, 'utf8')) as Score[];
    expect(scores.map((s) => `${s.id}.json`).sort()).toEqual([...files].sort());
  });
});
