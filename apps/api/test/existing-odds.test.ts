/**
 * Fixed chase odds (packages/core/src/packs/chase.ts) must not move a single weight in the packs
 * already on sale. This solves every pack of every category that existed before it, through the
 * same path as the seed and the price job (solveLevel with the catalog's chase settings), and pins
 * the result to the digest solveVolatility gives on main without fixed chase (06941f16, after #102 moved the iPhone 17 to $929).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { levelChaseOdds, solveLevel, VOLATILITIES } from '@rip/core';
import { INSTALLED_CATEGORIES } from '../src/registry';
import { jokerCatalogs } from '../src/joker';

const EXISTING = ['fragrances', 'makeup', 'bags', 'wallets', 'tech', 'golf', 'lego', 'gold'];
const DIGEST_ON_MAIN = '559d055b14ca662ccfe7b3c2122b7fbcce52b2e3bd0194e4e8a9aee7d17f83da';
/** The $5 Joker packs as main's stock.ts solves them (solveWeights for Classic, solveVolatility for Steady and Wild) at af591a8d. */
const JOKER_DIGEST_ON_MAIN = '0d0ca65d73f4a2c1edd964c12be117cdb144eb6d0551bbe04cd442885a74dd44';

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
        const chase = units.map((p) => p.chase ?? null);
        const t = spec.targetEvBps ?? 9000;
        const band = { priceCents: spec.priceCents, targetEvBps: t, evBandLowBps: t - 500, evBandHighBps: t + 500 };
        for (const level of VOLATILITIES) {
          const r = solveLevel(values, chase, band, level, level === 'wild' ? 'standard' : spec.classicShape, levelChaseOdds(spec.chaseOneIn, level));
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

  it('the $5 Joker packs get the same weights on every level, from their exact-cent values', async () => {
    const base = [];
    for (const c of INSTALLED_CATEGORIES) if (c.catalog) base.push(await c.catalog());
    const h = createHash('sha256');
    let units = 0;
    let exactCents = 0;
    for (const catalog of jokerCatalogs(base)) {
      for (const spec of catalog.packs) {
        expect(spec.tier).toBe('joker');
        expect(spec.chaseOneIn).toBeUndefined();
        const values = catalog.pools[spec.pool]!.flatMap((p) => Array.from({ length: p.units }, () => p.valueCents));
        units += values.length;
        exactCents += values.filter((v) => v % 100n !== 0n).length;
        const t = spec.targetEvBps ?? 9000;
        const band = { priceCents: spec.priceCents, targetEvBps: t, evBandLowBps: t - 500, evBandHighBps: t + 500 };
        for (const level of VOLATILITIES) {
          const r = solveLevel(values, values.map(() => false), band, level, level === 'wild' ? 'standard' : spec.classicShape, null);
          expect(r.ok, `${spec.slug} ${level}`).toBe(true);
          h.update(`${catalog.categoryId}/${spec.slug}/${level}:${r.ok ? r.weights.join(',') : r.reason}\n`);
        }
      }
    }
    expect(units).toBe(36);
    // Joker values are exact cents (32 of the 36 are not whole dollars); nothing on this path rounds them.
    expect(exactCents).toBe(32);
    expect(h.digest('hex')).toBe(JOKER_DIGEST_ON_MAIN);
  });
});
