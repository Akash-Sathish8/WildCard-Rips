/**
 * Fixed chase odds (packages/core/src/packs/chase.ts) must not move a single weight in the packs
 * already on sale. This solves every pack of every category that existed before it, through the
 * same path as the seed and the price job (solveLevel with the catalog's chase settings), and pins
 * the result to the digest the solver gave on main before fixed chase existed (369e2f2).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { solveLevel, VOLATILITIES } from '@rip/core';
import { INSTALLED_CATEGORIES } from '../src/registry';

const EXISTING = ['fragrances', 'makeup', 'bags', 'wallets', 'tech', 'golf', 'lego', 'gold'];
const DIGEST_ON_MAIN = 'df03ccd46de55fdb31733b5b2a516631c6e3c8702f2f4eb5d872dc2a182a851a';

describe('existing packs keep exactly the same odds', () => {
  it('every weight of every level of the 36 catalog packs (the 28 on sale among them) is unchanged', async () => {
    const h = createHash('sha256');
    const slugs: string[] = [];
    for (const category of INSTALLED_CATEGORIES.filter((c) => EXISTING.includes(c.id))) {
      const catalog = await category.catalog!();
      for (const spec of catalog.packs) {
        slugs.push(spec.slug);
        expect(spec.chaseOneIn).toBeUndefined();
        const products = catalog.pools[spec.pool]!;
        expect(products.some((p) => p.chase)).toBe(false);
        const units = products.flatMap((p) => Array.from({ length: p.units }, () => p));
        const values = units.map((p) => p.valueCents);
        const chase = units.map((p) => p.chase === true);
        const t = spec.targetEvBps ?? 9000;
        const band = { priceCents: spec.priceCents, targetEvBps: t, evBandLowBps: t - 500, evBandHighBps: t + 500 };
        for (const level of VOLATILITIES) {
          const r = solveLevel(values, chase, band, level, level === 'wild' ? 'standard' : spec.classicShape, spec.chaseOneIn?.[level] ?? null);
          h.update(`${catalog.categoryId}/${spec.slug}/${level}:${r.ok ? r.weights.join(',') : r.reason}\n`);
        }
      }
    }
    expect(slugs).toHaveLength(36);
    const live = Object.keys((JSON.parse(readFileSync(new URL('../../../docs/designs/pack-snapshot.json', import.meta.url), 'utf8')) as { packs: Record<string, unknown> }).packs);
    expect(live).toHaveLength(28);
    for (const slug of live) expect(slugs).toContain(slug);
    expect(h.digest('hex')).toBe(DIGEST_ON_MAIN);
  });
});
