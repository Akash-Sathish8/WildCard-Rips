/**
 * The contract test suite every category plug-in must pass.
 *
 *   import { runCategoryPluginContract } from '@rip/core/testing';
 *   runCategoryPluginContract(() => createFragrancePlugin(fixtureDeps), fixtures);
 */
import { describe, expect, it } from 'vitest';
import { buybackOfferAt, validateBuybackPolicy } from '../buyback/policy';
import { catalogProblems, type CategoryCatalog } from '../categories/catalog';
import { categoryManifest, itemDisplay, ITEM_ART_KINDS } from '../categories/manifest';
import type { CategoryPlugin, Item } from '../categories/plugin';
import { assertValidPlugin, CategoryRegistry } from '../categories/registry';

export interface PluginContractFixtures {
  /** Attribute objects the plug-in must accept and authenticate successfully. */
  valid: Array<{ title: string; attributes: unknown }>;
  /** Attribute objects the itemSchema must reject. */
  invalid: unknown[];
  /** An item that parses but must fail authentication. */
  authFailure?: { title: string; attributes: unknown };
  /** The category's starting catalog: checked against the manifest, every unit must parse and authenticate. */
  catalog?: CategoryCatalog;
}

export function runCategoryPluginContract(makePlugin: () => CategoryPlugin, fixtures: PluginContractFixtures): void {
  const plugin = makePlugin();

  const asItem = (f: { title: string; attributes: unknown }, i: number): Item => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    categoryId: plugin.id,
    title: f.title,
    attributes: plugin.itemSchema.parse(f.attributes),
    costBasisCents: 100n,
  });

  describe(`category plug-in contract: ${plugin.id}`, () => {
    it('is structurally valid and registers', () => {
      expect(() => assertValidPlugin(plugin)).not.toThrow();
      const reg = new CategoryRegistry([plugin]);
      expect(reg.get(plugin.id)).toBe(plugin);
    });

    it('has fixtures to test with', () => {
      expect(fixtures.valid.length).toBeGreaterThan(0);
      expect(fixtures.invalid.length).toBeGreaterThan(0);
    });

    it('itemSchema accepts every valid fixture', () => {
      for (const f of fixtures.valid) expect(plugin.itemSchema.safeParse(f.attributes).success).toBe(true);
    });

    it('itemSchema rejects every invalid fixture', () => {
      for (const bad of fixtures.invalid) expect(plugin.itemSchema.safeParse(bad).success).toBe(false);
    });

    it('authenticate() passes valid items and returns a well-formed result', async () => {
      for (const f of fixtures.valid) {
        const res = await plugin.authenticate({ categoryId: plugin.id, title: f.title, attributes: plugin.itemSchema.parse(f.attributes) });
        expect(res.ok).toBe(true);
        expect(typeof res.method).toBe('string');
        expect(Array.isArray(res.reasons)).toBe(true);
        expect(res.checkedAt).toBeInstanceOf(Date);
        expect(typeof res.details).toBe('object');
      }
    });

    it('authenticate() reports failures without throwing', async () => {
      if (!fixtures.authFailure) return;
      const f = fixtures.authFailure;
      const res = await plugin.authenticate({ categoryId: plugin.id, title: f.title, attributes: plugin.itemSchema.parse(f.attributes) });
      expect(res.ok).toBe(false);
      expect(res.reasons.length).toBeGreaterThan(0);
    });

    it('priceOracle() returns non-negative bigint cents with a source, at or above any floor', async () => {
      let i = 0;
      for (const f of fixtures.valid) {
        const item = asItem(f, i++);
        const quote = await plugin.priceOracle(item);
        expect(typeof quote.cents).toBe('bigint');
        expect(quote.cents >= 0n).toBe(true);
        expect(quote.source.length).toBeGreaterThan(0);
        expect(quote.asOf).toBeInstanceOf(Date);
        if (quote.components) for (const v of Object.values(quote.components)) expect(v).toMatch(/^-?\d+$/);
        if (plugin.valueFloor) {
          const floor = await plugin.valueFloor(item);
          expect(typeof floor).toBe('bigint');
          expect(quote.cents >= floor).toBe(true);
        }
      }
    });

    it('buyback policy is valid and never increases over time', () => {
      expect(validateBuybackPolicy(plugin.buybackPolicy)).toEqual([]);
      const t0 = new Date('2026-01-01T00:00:00Z');
      let prev = Number.POSITIVE_INFINITY;
      for (const s of [0, 1, 60, 119, 120, 3600, 86_399, 86_400, 864_000, 31_536_000]) {
        const { bps } = buybackOfferAt(plugin.buybackPolicy, 10_000n, t0, new Date(t0.getTime() + s * 1000));
        expect(bps).toBeLessThanOrEqual(prev);
        prev = bps;
      }
    });

    it('shipping rules are well-formed', () => {
      const r = plugin.shippingRules;
      expect(typeof r.insuranceRequired).toBe('boolean');
      expect(typeof r.hazmat).toBe('boolean');
      expect(r.signatureRequiredAboveCents === null || typeof r.signatureRequiredAboveCents === 'bigint').toBe(true);
      expect(Array.isArray(r.blockedShipRegions)).toBe(true);
    });

    it('has a usable manifest (noun, shelves, art kind)', () => {
      const m = categoryManifest(plugin);
      expect(m.id).toBe(plugin.id);
      expect(m.noun.one.length).toBeGreaterThan(0);
      expect(m.noun.many.length).toBeGreaterThan(0);
      expect(ITEM_ART_KINDS).toContain(m.art);
    });

    it('presentItem() (if provided) gives display fields the apps can lay out', () => {
      if (!plugin.presentItem) return;
      for (const f of fixtures.valid) {
        const p = plugin.presentItem(plugin.itemSchema.parse(f.attributes));
        const d = itemDisplay(f.title, p, categoryManifest(plugin).art);
        expect(d.name.length).toBeGreaterThan(0);
        expect(d.scale).toBeGreaterThan(0);
        expect(ITEM_ART_KINDS).toContain(d.art.kind);
        if (p.display?.scale !== undefined) expect(p.display.scale, 'display.scale is 0.1…1.1').toBe(d.scale);
        for (const v of Object.values(d.art.hints)) expect(['string', 'number', 'boolean']).toContain(typeof v);
      }
    });

    it('catalog (if given) is valid and every unit passes intake', async () => {
      const catalog = fixtures.catalog;
      if (!catalog) return;
      expect(catalogProblems(catalog, categoryManifest(plugin))).toEqual([]);
      for (const products of Object.values(catalog.pools)) {
        for (const c of products) {
          const parsed = plugin.itemSchema.safeParse(c.unitAttributes(0));
          expect(parsed.success, `${c.key}: ${parsed.success ? '' : parsed.error.message}`).toBe(true);
          const auth = await plugin.authenticate({ categoryId: plugin.id, title: c.title, attributes: parsed.data });
          expect(auth.ok, `${c.key}: ${auth.reasons.join('; ')}`).toBe(true);
        }
      }
    });

    it('presentItem() (if provided) returns a card-ready description', () => {
      if (!plugin.presentItem) return;
      for (const f of fixtures.valid) {
        const p = plugin.presentItem(plugin.itemSchema.parse(f.attributes));
        expect(typeof p.subtitle).toBe('string');
        expect(Array.isArray(p.badges)).toBe(true);
        for (const fact of p.facts) {
          expect(typeof fact.label).toBe('string');
          expect(typeof fact.value).toBe('string');
        }
      }
    });
  });
}
