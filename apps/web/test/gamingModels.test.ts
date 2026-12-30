import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { passedItems } from '../scripts/three-items.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const DIR = '../three-items-gaming/';
const catalog = JSON.parse(read('../../../packages/categories/gaming/data/catalog.json')) as { products: Record<string, { product: string }> };
/** Products with a model that aren't in the catalog yet. */
const CANDIDATES = JSON.parse(read('../scripts/gaming-models/candidates.json')) as Record<string, string>;
const files = readdirSync(new URL(DIR, import.meta.url)).filter((f) => f.endsWith('.json') && f !== '_passes.json');
const items = files.map((f) => ({ file: f, text: read(DIR + f), item: JSON.parse(read(DIR + f)) as { id: string; title: string; gaming: { parts: { s: string; c: string; j?: number }[]; joints?: unknown[] } } }));

/**
 * Products still without a model: figures of game characters, waiting for the owner's decision on the
 * rights to show them. Only ever make this list shorter. The category can't be opened while it isn't empty.
 */
const WAITING = JSON.parse(read('../scripts/gaming-models/waiting.json')) as string[];

describe('gaming models', () => {
  it('every product has its model, or is on the waiting list', () => {
    const have = new Set(passedItems().map((i) => i.id));
    expect(Object.keys(catalog.products).filter((id) => !have.has(id)).sort()).toEqual([...WAITING].sort());
  });

  it('no product goes on sale while one is waiting', async () => {
    if (WAITING.length) expect(read('../../../packages/categories/gaming/src/index.ts')).toMatch(/rippable: false/);
  });

  it('are named by their product, and only versions of one product share a shape', () => {
    const seen = new Map<string, { id: string; words: Set<string> }>();
    const words = (title: string) => new Set(title.toLowerCase().split(/\s+/));
    for (const { file, item } of items) {
      expect(`${item.id}.json`).toBe(file);
      expect(item.title, item.id).toBe(catalog.products[item.id]?.product ?? CANDIDATES[item.id]);
      const shape = JSON.stringify(item.gaming.parts.map(({ c: _, ...rest }) => rest));
      // Three words in common: the same product in another colour, or from another store.
      const twin = seen.get(shape);
      const mine = words(item.title);
      if (twin) expect([...mine].filter((w) => twin.words.has(w)).length, `${item.id} is ${twin.id} in other colours`).toBeGreaterThan(2);
      else seen.set(shape, { id: item.id, words: mine });
    }
  });

  it('are shapes and colours only: no pictures, no lettering', () => {
    for (const { file, text, item } of items) {
      expect(text.replace(/"title":"(?:[^"\\]|\\.)*"/, ''), file).not.toMatch(/https?:|data:|\.(webp|png|jpe?g|svg|bin)\b|"(image|skin|photo|text|label_text|font)"/i);
      expect(text, file).not.toContain('null');
      for (const p of item.gaming.parts) {
        expect(p.s, file).toMatch(/^(blob|box|cyl|cap|ring|turn|cut|tube|hull)$/);
        expect(p.c, file).toMatch(/^[0-9a-f]{6}$/i);
        if (p.j !== undefined) expect(item.gaming.joints?.[p.j], `${file}: joint ${p.j}`).toBeDefined();
      }
    }
  });
});
