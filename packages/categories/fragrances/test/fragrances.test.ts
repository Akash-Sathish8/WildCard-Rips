import { describe, expect, it } from 'vitest';
import { catalogProblems, categoryManifest, isRegionListed } from '@rip/core';
import catalogJson from '../../../../docs/fragrance-catalog.json' with { type: 'json' };
import { runCategoryPluginContract } from '@rip/core/testing';
import {
  createFixtureFragrancePlugin,
  fragranceAttributesSchema,
  parseFragranceCatalog,
  scaleByFill,
  type FragranceAttributes,
} from '../src/index';

const aventus: FragranceAttributes = {
  brand: 'Creed',
  name: 'Aventus',
  concentration: 'edp',
  sizeMl: 100,
  condition: 'sealed',
  fillPercent: 100,
  family: 'woody',
  discontinued: false,
  gender: null,
  launchYear: null,
  guideValueCents: '36000',
};

const vintageAventus: FragranceAttributes = {
  ...aventus,
  sizeMl: 250,
  discontinued: true,
  guideValueCents: '280000',
};

const leMaleTester: FragranceAttributes = {
  ...aventus,
  brand: 'Jean Paul Gaultier',
  name: 'Le Male',
  concentration: 'edt',
  sizeMl: 75,
  condition: 'tester',
  family: 'aromatic',
  guideValueCents: '4500',
};

const ombreLeatherPartial: FragranceAttributes = {
  ...aventus,
  brand: 'Tom Ford',
  name: 'Ombré Leather',
  condition: 'partial',
  fillPercent: 80,
  family: 'leather',
  guideValueCents: '16500',
};

const diorHomme: FragranceAttributes = {
  ...aventus,
  brand: 'Dior',
  name: 'Homme',
  concentration: 'edt',
  condition: 'unboxed',
  discontinued: true,
  guideValueCents: '52000',
};

runCategoryPluginContract(() => createFixtureFragrancePlugin(), {
  catalog: parseFragranceCatalog(catalogJson),
  valid: [
    { title: 'Creed Aventus EDP 100 ml', attributes: aventus },
    { title: 'Creed Aventus EDP 250 ml', attributes: vintageAventus },
    { title: 'Jean Paul Gaultier Le Male EDT 75 ml (tester)', attributes: leMaleTester },
    { title: 'Tom Ford Ombré Leather EDP 100 ml (80%)', attributes: ombreLeatherPartial },
    { title: 'Dior Homme EDT 100 ml', attributes: diorHomme },
    { title: 'Tom Ford Ombré Leather EDP 100 ml (50%)', attributes: { ...ombreLeatherPartial, fillPercent: 50 } },
  ],
  invalid: [
    { ...aventus, fillPercent: 80 },
    { ...ombreLeatherPartial, fillPercent: 100 },
    { ...ombreLeatherPartial, fillPercent: 0 },
    { ...ombreLeatherPartial, fillPercent: 80.5 },
    { ...aventus, sizeMl: 0 },
    { ...aventus, sizeMl: 1001 },
    { ...aventus, sizeMl: 100.5 },
    { ...aventus, concentration: 'eau_fraiche' },
    { ...aventus, condition: 'used' },
    { ...aventus, family: 'musk' },
    { ...aventus, launchYear: 2010.5 },
    { ...aventus, brand: '' },
    { ...aventus, guideValueCents: '360.00' },
    { ...aventus, guideValueCents: 36000 },
  ],
  authFailure: { title: 'Too empty', attributes: { ...ombreLeatherPartial, fillPercent: 20 } },
});

const item = (attributes: FragranceAttributes) => ({ id: 'i', categoryId: 'fragrances', title: 't', attributes, costBasisCents: 0n });
const draft = (attributes: FragranceAttributes) => ({ categoryId: 'fragrances', title: 't', attributes });

describe('fragrance schema', () => {
  it('defaults the optional fields', () => {
    const { discontinued: _d, guideValueCents: _g, ...bare } = aventus;
    expect(fragranceAttributesSchema.parse(bare)).toMatchObject({ discontinued: false, guideValueCents: null });
  });

  it('keeps no batch code or production year', () => {
    const parsed = fragranceAttributesSchema.parse({ ...aventus, batchCode: 'A4223E01', productionYear: 2010 });
    expect(parsed).not.toHaveProperty('batchCode');
    expect(parsed).not.toHaveProperty('productionYear');
  });
});

describe('fragrance authentication', () => {
  it('passes a full bottle with nothing to look up', async () => {
    const res = await createFixtureFragrancePlugin().authenticate(draft(vintageAventus));
    expect(res).toMatchObject({ ok: true, method: 'supplier', reasons: [] });
    expect(res.reference).toBeUndefined();
  });

  it('fails partials under 50% full and accepts 50% and up', async () => {
    const plugin = createFixtureFragrancePlugin();
    const low = await plugin.authenticate(draft({ ...ombreLeatherPartial, fillPercent: 49 }));
    expect(low.ok).toBe(false);
    expect(low.reasons).toEqual(['Partials must be at least 50% full, this one is 49%']);
    expect((await plugin.authenticate(draft({ ...ombreLeatherPartial, fillPercent: 50 }))).ok).toBe(true);
  });

  it('accepts testers', async () => {
    expect((await createFixtureFragrancePlugin().authenticate(draft(leMaleTester))).ok).toBe(true);
  });
});

describe('fragrance pricing', () => {
  it('scales by fill with integer math, rounding down', () => {
    expect(scaleByFill(16_500n, 100)).toBe(16_500n);
    expect(scaleByFill(16_500n, 80)).toBe(13_200n);
    expect(scaleByFill(9_999n, 75)).toBe(7_499n);
  });

  it('prices a full bottle at the guide value', async () => {
    const q = await createFixtureFragrancePlugin().priceOracle(item(aventus));
    expect(q).toMatchObject({ cents: 36_000n, source: 'intake_guide', components: { guideCents: '36000', fillPercent: '100' } });
  });

  it('prices a partial at its share of the full-bottle guide', async () => {
    const q = await createFixtureFragrancePlugin().priceOracle(item(ombreLeatherPartial));
    expect(q).toMatchObject({ cents: 13_200n, source: 'intake_guide', components: { guideCents: '16500', fillPercent: '80' } });
  });

  it('has no hard value floor', async () => {
    const plugin = createFixtureFragrancePlugin();
    expect(plugin.valueFloor).toBeUndefined();
    expect((await plugin.priceOracle(item(aventus))).floorCents).toBeUndefined();
  });

  it('prices an item with no guide at zero', async () => {
    const q = await createFixtureFragrancePlugin().priceOracle(item({ ...aventus, guideValueCents: null }));
    expect(q).toMatchObject({ cents: 0n, source: 'no_guide' });
  });
});

describe('fragrance shipping', () => {
  const rules = createFixtureFragrancePlugin().shippingRules;

  it('ships as hazmat', () => {
    expect(rules).toMatchObject({ hazmat: true });
  });

  it('blocks air-only destinations and nothing in the contiguous US', () => {
    for (const r of ['US-AK', 'US-HI', 'US-PR', 'US-VI', 'US-GU', 'US-AS', 'US-MP', 'US-UM', 'PR', 'GU', 'VI']) {
      expect(isRegionListed(rules.blockedShipRegions, r)).toBe(true);
    }
    for (const r of ['US-NC', 'US-CA', 'US-WA', 'US-NY', 'US-DC', 'US']) {
      expect(isRegionListed(rules.blockedShipRegions, r)).toBe(false);
    }
  });
});

describe('fragrance item cards', () => {
  const present = (a: FragranceAttributes) => createFixtureFragrancePlugin().presentItem!(fragranceAttributesSchema.parse(a));
  it('keeps a vial’s actual unit and never invents a bottle volume', () => {
    expect(present({ ...aventus, sizeMl: null, vialSize: '0.02 oz vial' }).subtitle).toContain('0.02 oz vial');
    expect(present({ ...aventus, sizeMl: null, vialSize: 'vial on card' }).subtitle).toContain('vial on card');
    expect(fragranceAttributesSchema.safeParse({ ...aventus, sizeMl: null }).success).toBe(false);
    expect(fragranceAttributesSchema.safeParse({ ...aventus, vialSize: 'vial on card' }).success).toBe(false);
  });


  it('describes a discontinued bottle with no batch or year', () => {
    expect(present(vintageAventus)).toEqual({
      subtitle: 'Eau de Parfum · 250 ml',
      badges: ['Discontinued'],
      facts: [
        { label: 'Brand', value: 'Creed' },
        { label: 'Fragrance', value: 'Aventus' },
        { label: 'Concentration', value: 'Eau de Parfum' },
        { label: 'Size', value: '250 ml' },
        { label: 'Family', value: 'Woody' },
      ],
      display: {
        brand: 'Creed',
        name: 'Aventus',
        label: 'Creed Aventus',
        detail: 'Eau de Parfum · 250 ml',
        highlight: 'Discontinued',
        scale: 1.1,
        heightCm: 16,
        art: { kind: 'bottle', hints: { seed: 'Creed|Aventus', family: 'woody', fill: 1, travel: false } },
      },
    });
  });

  it('gives the art what it needs: highlight, size and fill', () => {
    expect(present(ombreLeatherPartial).display).toMatchObject({ highlight: 'Partial', art: { hints: { fill: 0.8, family: 'leather' } } });
    expect(present(leMaleTester).display?.highlight).toBe('Tester');
    expect(present(diorHomme).display?.highlight).toBe('Discontinued');
    expect(present(aventus).display?.highlight).toBeNull();
    expect(present({ ...aventus, sizeMl: 10 }).display).toMatchObject({ scale: 0.5, heightCm: 7, art: { hints: { travel: true } } });
  });

  it('declares its shelves, noun and bottle art', () => {
    const m = categoryManifest(createFixtureFragrancePlugin());
    expect(m).toMatchObject({ id: 'fragrances', noun: { one: 'bottle', many: 'bottles' }, art: 'bottle' });
    expect(m.shelves.map((s) => s.id)).toEqual(['him', 'her']);
  });

  it('describes a partial', () => {
    const p = present(ombreLeatherPartial);
    expect(p.badges).toEqual(['Partial, 80% full']);
    expect(p.facts).toContainEqual({ label: 'Condition', value: 'Partial, 80% full' });
    expect(p.facts).toContainEqual({ label: 'Family', value: 'Leather' });
    expect(p.facts.map((f) => f.label)).toEqual(['Brand', 'Fragrance', 'Concentration', 'Size', 'Condition', 'Family']);
  });

  it('tags only what we know: no Sealed, no batch, no year', () => {
    // A sealed bottle has no condition tag or fact (we don't inspect bottles, so we don't claim it).
    expect(present(aventus).badges).toEqual([]);
    expect(present(aventus).facts.map((f) => f.label)).toEqual(['Brand', 'Fragrance', 'Concentration', 'Size', 'Family']);
    expect(present(diorHomme).badges).toEqual(['Unboxed', 'Discontinued']);
    expect(present(leMaleTester).badges).toEqual(['Tester']);
  });

  it('adds launch year and audience last', () => {
    const p = present({ ...aventus, launchYear: 2010, gender: 'men' });
    expect(p.facts.slice(-2)).toEqual([
      { label: 'Launched', value: '2010' },
      { label: 'For', value: 'Men' },
    ]);
    expect(present({ ...aventus, gender: 'unisex' }).facts.at(-1)).toEqual({ label: 'For', value: 'Everyone' });
    expect(present({ ...aventus, gender: 'women' }).facts.at(-1)).toEqual({ label: 'For', value: 'Women' });
  });

  it('labels every concentration', () => {
    const subtitles = (['cologne', 'edt', 'edp', 'parfum', 'extrait'] as const).map((concentration) => present({ ...aventus, concentration }).subtitle);
    expect(subtitles).toEqual([
      'Eau de Cologne · 100 ml',
      'Eau de Toilette · 100 ml',
      'Eau de Parfum · 100 ml',
      'Parfum · 100 ml',
      'Extrait de Parfum · 100 ml',
    ]);
  });
});

describe('fragrance catalog', () => {
  const catalog = parseFragranceCatalog(catalogJson);
  const plugin = createFixtureFragrancePlugin();

  it('parses the real catalog into a valid generic catalog', () => {
    expect(catalogProblems(catalog, categoryManifest(plugin))).toEqual([]);
    expect(catalog.packs.length).toBeGreaterThan(0);
    expect(new Set(catalog.packs.map((p) => p.shelf))).toEqual(new Set(['him', 'her']));
  });

  it('gives every unit valid attributes, with no batch code', () => {
    const [first] = Object.values(catalog.pools);
    const product = first![0]!;
    const a = product.unitAttributes(0);
    const b = product.unitAttributes(1);
    expect(plugin.itemSchema.safeParse(a).success).toBe(true);
    expect(a).toEqual(b);
    expect(a).not.toHaveProperty('batchCode');
    expect(a.guideValueCents).toBe(product.valueCents.toString());
  });
});
