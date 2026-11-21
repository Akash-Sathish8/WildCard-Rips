import { describe, expect, it } from 'vitest';
import { catalogProblems, categoryManifest, isRegionListed } from '@rip/core';
import catalogJson from '../../../../docs/fragrance-catalog.json' with { type: 'json' };
import { runCategoryPluginContract } from '@rip/core/testing';
import {
  createAttributeGuide,
  createFixtureBatchCodeVerifier,
  createFixtureFragrancePlugin,
  createFragrancePlugin,
  FIXTURE_UNKNOWN_BATCH_CODE,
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
  batchCode: 'A4223E01',
  productionYear: null,
  discontinued: false,
  gender: null,
  launchYear: null,
  guideValueCents: '36000',
};

const vintageAventus: FragranceAttributes = {
  ...aventus,
  sizeMl: 250,
  batchCode: 'A1310W01',
  productionYear: 2010,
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
  batchCode: '22K0501',
  guideValueCents: '4500',
};

const ombreLeatherPartial: FragranceAttributes = {
  ...aventus,
  brand: 'Tom Ford',
  name: 'Ombré Leather',
  condition: 'partial',
  fillPercent: 80,
  family: 'leather',
  batchCode: 'B54',
  guideValueCents: '16500',
};

const diorHomme: FragranceAttributes = {
  ...aventus,
  brand: 'Dior',
  name: 'Homme',
  concentration: 'edt',
  condition: 'unboxed',
  batchCode: '6R01',
  productionYear: 2006,
  discontinued: true,
  guideValueCents: '52000',
};

runCategoryPluginContract(() => createFixtureFragrancePlugin(), {
  catalog: parseFragranceCatalog(catalogJson),
  valid: [
    { title: 'Creed Aventus EDP 100 ml', attributes: aventus },
    { title: 'Creed Aventus EDP 250 ml, 2010 batch', attributes: vintageAventus },
    { title: 'Jean Paul Gaultier Le Male EDT 75 ml (tester)', attributes: leMaleTester },
    { title: 'Tom Ford Ombré Leather EDP 100 ml (80%)', attributes: ombreLeatherPartial },
    { title: 'Dior Homme EDT 100 ml, 2006 batch', attributes: diorHomme },
    { title: 'Tom Ford Ombré Leather EDP 100 ml (50%)', attributes: { ...ombreLeatherPartial, fillPercent: 50 } },
  ],
  invalid: [
    { ...aventus, batchCode: 'a4223e01' },
    { ...aventus, batchCode: 'AB' },
    { ...aventus, batchCode: 'A4223E01XXXXX' },
    { ...aventus, batchCode: 'A42-23' },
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
    { ...aventus, productionYear: 2010.5 },
    { ...aventus, brand: '' },
    { ...aventus, guideValueCents: '360.00' },
    { ...aventus, guideValueCents: 36000 },
  ],
  authFailure: { title: 'Unknown batch', attributes: { ...aventus, batchCode: FIXTURE_UNKNOWN_BATCH_CODE } },
});

const item = (attributes: FragranceAttributes) => ({ id: 'i', categoryId: 'fragrances', title: 't', attributes, costBasisCents: 0n });
const draft = (attributes: FragranceAttributes) => ({ categoryId: 'fragrances', title: 't', attributes });

describe('fragrance schema', () => {
  it('defaults the optional fields', () => {
    const { productionYear: _y, discontinued: _d, guideValueCents: _g, ...bare } = aventus;
    expect(fragranceAttributesSchema.parse(bare)).toMatchObject({ productionYear: null, discontinued: false, guideValueCents: null });
  });
});

describe('fragrance authentication', () => {
  it('passes a known batch code and records the lookup', async () => {
    const res = await createFixtureFragrancePlugin().authenticate(draft(vintageAventus));
    expect(res).toMatchObject({ ok: true, method: 'batch_code_lookup', reference: 'A1310W01', reasons: [] });
    expect(res.details).toMatchObject({ verifier: 'fixture', record: { batchCode: 'A1310W01', producedYear: 2010 } });
  });

  it('fails when the batch code is not on file', async () => {
    const res = await createFixtureFragrancePlugin().authenticate(draft({ ...aventus, batchCode: FIXTURE_UNKNOWN_BATCH_CODE }));
    expect(res.ok).toBe(false);
    expect(res.reasons).toEqual([`No Creed batch on file for code ${FIXTURE_UNKNOWN_BATCH_CODE}`]);
  });

  it('fails when the year on file differs from the claimed production year', async () => {
    const plugin = createFragrancePlugin({
      batchVerifier: createFixtureBatchCodeVerifier({ years: { A1310W01: 2013, A4223E01: null } }),
      priceGuide: createAttributeGuide(),
    });
    const wrongYear = await plugin.authenticate(draft(vintageAventus));
    expect(wrongYear.ok).toBe(false);
    expect(wrongYear.reasons[0]).toMatch(/produced in 2013, item claims 2010/);

    const undated = await plugin.authenticate(draft({ ...aventus, productionYear: 2022 }));
    expect(undated.ok).toBe(false);
    expect(undated.reasons[0]).toMatch(/no production year on file/);

    // No claimed year: nothing to contradict.
    expect((await plugin.authenticate(draft({ ...vintageAventus, productionYear: null }))).ok).toBe(true);
  });

  it('fails partials under 50% full and accepts 50% and up', async () => {
    const plugin = createFixtureFragrancePlugin();
    const low = await plugin.authenticate(draft({ ...ombreLeatherPartial, fillPercent: 49 }));
    expect(low.ok).toBe(false);
    expect(low.reasons).toEqual(['Partials must be at least 50% full, this one is 49%']);
    expect((await plugin.authenticate(draft({ ...ombreLeatherPartial, fillPercent: 50 }))).ok).toBe(true);
  });

  it('reports every failure at once', async () => {
    const res = await createFixtureFragrancePlugin().authenticate(draft({ ...ombreLeatherPartial, fillPercent: 20, batchCode: FIXTURE_UNKNOWN_BATCH_CODE }));
    expect(res.ok).toBe(false);
    expect(res.reasons).toHaveLength(2);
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

  it('ships as insured, signature-above-$500 hazmat', () => {
    expect(rules).toMatchObject({ hazmat: true, insuranceRequired: true, signatureRequiredAboveCents: 50_000n });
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

  it('describes a discontinued, dated bottle', () => {
    expect(present(vintageAventus)).toEqual({
      subtitle: 'Eau de Parfum · 250 ml',
      badges: ['Sealed', 'Discontinued', '2010 batch'],
      facts: [
        { label: 'Brand', value: 'Creed' },
        { label: 'Fragrance', value: 'Aventus' },
        { label: 'Concentration', value: 'Eau de Parfum' },
        { label: 'Size', value: '250 ml' },
        { label: 'Condition', value: 'Sealed' },
        { label: 'Family', value: 'Woody' },
        { label: 'Batch', value: 'A1310W01' },
        { label: 'Produced', value: '2010' },
      ],
      display: {
        brand: 'Creed',
        name: 'Aventus',
        detail: 'Eau de Parfum · 250 ml',
        highlight: '2010 batch',
        scale: 1.1,
        heightCm: 16,
        art: { kind: 'bottle', hints: { seed: 'Creed|Aventus', family: 'woody', fill: 1, travel: false } },
      },
    });
  });

  it('gives the art what it needs: highlight, size and fill', () => {
    expect(present(ombreLeatherPartial).display).toMatchObject({ highlight: 'Partial', art: { hints: { fill: 0.8, family: 'leather' } } });
    expect(present(leMaleTester).display?.highlight).toBe('Tester');
    expect(present({ ...diorHomme, productionYear: null }).display?.highlight).toBe('Discontinued');
    expect(present({ ...aventus, productionYear: 2022 }).display?.highlight).toBeNull();
    expect(present({ ...aventus, sizeMl: 10 }).display).toMatchObject({ scale: 0.5, heightCm: 7, art: { hints: { travel: true } } });
  });

  it('declares its shelves, noun and bottle art', () => {
    const m = categoryManifest(createFixtureFragrancePlugin());
    expect(m).toMatchObject({ id: 'fragrances', noun: { one: 'bottle', many: 'bottles' }, art: 'bottle' });
    expect(m.shelves.map((s) => s.id)).toEqual(['him', 'her']);
  });

  it('describes a partial with no known year', () => {
    const p = present(ombreLeatherPartial);
    expect(p.badges).toEqual(['Partial, 80% full']);
    expect(p.facts).toContainEqual({ label: 'Condition', value: 'Partial, 80% full' });
    expect(p.facts).toContainEqual({ label: 'Family', value: 'Leather' });
    expect(p.facts.map((f) => f.label)).toEqual(['Brand', 'Fragrance', 'Concentration', 'Size', 'Condition', 'Family', 'Batch']);
  });

  it('only shows the batch year badge on discontinued bottles', () => {
    expect(present({ ...aventus, productionYear: 2022 }).badges).toEqual(['Sealed']);
    expect(present({ ...aventus, productionYear: 2022 }).facts.at(-1)).toEqual({ label: 'Produced', value: '2022' });
    expect(present({ ...diorHomme, productionYear: null }).badges).toEqual(['Unboxed', 'Discontinued']);
    expect(present(leMaleTester).badges).toEqual(['Tester']);
  });

  it('adds launch year and audience after the batch facts', () => {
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

  it('gives every unit valid attributes and its own batch code', () => {
    const [first] = Object.values(catalog.pools);
    const product = first![0]!;
    const a = product.unitAttributes(0);
    const b = product.unitAttributes(1);
    expect(plugin.itemSchema.safeParse(a).success).toBe(true);
    expect(a.batchCode).not.toBe(b.batchCode);
    expect(a.guideValueCents).toBe(product.valueCents.toString());
  });
});

describe('feed prices', () => {
  const plugin = createFixtureFragrancePlugin();
  it('take only sealed, full, current-production bottles; testers, partials and vintages are priced by hand (#45)', () => {
    expect(plugin.feedPriceApplies!(aventus)).toBe(true);
    expect(plugin.feedPriceApplies!(leMaleTester)).toBe(false);
    expect(plugin.feedPriceApplies!(ombreLeatherPartial)).toBe(false);
    expect(plugin.feedPriceApplies!(vintageAventus)).toBe(false);
  });
});
