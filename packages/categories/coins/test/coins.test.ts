import { describe, expect, it } from 'vitest';
import { runCategoryPluginContract } from '@rip/core/testing';
import {
  coinAttributesSchema,
  createAttributeGuide,
  createCoinsPlugin,
  createFixtureCertVerifier,
  createFixtureCoinsPlugin,
  createFixtureSpotProvider,
  formatOzt,
  meltValueCents,
  type CoinAttributes,
} from '../src/index';

const goldEagle: CoinAttributes = {
  grader: 'PCGS',
  certNumber: '45123456',
  grade: 'MS70',
  designation: 'First Strike',
  year: 2024,
  mintMark: 'W',
  denomination: '$50',
  country: 'US',
  series: 'American Gold Eagle',
  metal: 'gold',
  metalContentMicroOzt: 1_000_000,
  guideValueCents: '325000',
};

const morgan: CoinAttributes = {
  ...goldEagle,
  grader: 'NGC',
  certNumber: '4123456-001',
  grade: 'AU58',
  designation: null,
  year: 1921,
  mintMark: null,
  denomination: '$1',
  series: 'Morgan Dollar',
  metal: 'silver',
  metalContentMicroOzt: 773_440,
  guideValueCents: '4500',
};

const bullion: CoinAttributes = {
  ...goldEagle,
  grader: 'none',
  certNumber: null,
  grade: null,
  designation: null,
  series: 'American Silver Eagle',
  metal: 'silver',
  metalContentMicroOzt: 1_000_000,
  guideValueCents: null,
};

runCategoryPluginContract(() => createFixtureCoinsPlugin(), {
  valid: [
    { title: '2024-W American Gold Eagle 1 oz, PCGS MS70', attributes: goldEagle },
    { title: '1921 Morgan Dollar, NGC AU58', attributes: morgan },
    { title: 'American Silver Eagle 1 oz (raw)', attributes: bullion },
  ],
  invalid: [
    { ...goldEagle, certNumber: '123' },
    { ...goldEagle, grader: 'NGC' },
    { ...goldEagle, grade: 'MS71' },
    { ...goldEagle, grade: null },
    { ...bullion, certNumber: '12345678' },
    { ...goldEagle, metalContentMicroOzt: 1.5 },
    { ...goldEagle, metal: 'unobtainium' },
    { ...goldEagle, guideValueCents: '12.50' },
  ],
  authFailure: { title: 'Unknown cert', attributes: { ...goldEagle, certNumber: '99999999' } },
});

describe('coins pricing', () => {
  const item = (attributes: CoinAttributes) => ({ id: 'i', categoryId: 'coins', title: 't', attributes, costBasisCents: 0n });

  it('computes melt with integer math', () => {
    expect(meltValueCents(300_000n, 1_000_000)).toBe(300_000n);
    expect(meltValueCents(3_500n, 773_440)).toBe(2_707n); // 0.77344 ozt x $35.00
    expect(formatOzt(773_440)).toBe('0.7734 ozt');
    expect(formatOzt(1_000_000)).toBe('1.0000 ozt');
  });

  it('uses the guide value when above melt', async () => {
    const q = await createFixtureCoinsPlugin().priceOracle(item(goldEagle));
    expect(q).toMatchObject({ cents: 325_000n, source: 'intake_guide', floorCents: 300_000n });
  });

  it('floors at melt when the metal is worth more than the guide', async () => {
    const plugin = createCoinsPlugin({
      certVerifier: createFixtureCertVerifier(),
      spotPrices: createFixtureSpotProvider({ gold: 400_000n }),
      priceGuide: createAttributeGuide(),
    });
    const q = await plugin.priceOracle(item(goldEagle));
    expect(q).toMatchObject({ cents: 400_000n, source: 'melt' });
    expect(await plugin.valueFloor!(item(goldEagle))).toBe(400_000n);
  });

  it('prices raw bullion at melt', async () => {
    const q = await createFixtureCoinsPlugin().priceOracle(item(bullion));
    expect(q).toMatchObject({ cents: 3_500n, source: 'melt' });
  });

  it('fails authentication when the grade on file differs', async () => {
    const plugin = createCoinsPlugin({
      certVerifier: createFixtureCertVerifier({ grades: { '45123456': 'MS69' } }),
      spotPrices: createFixtureSpotProvider(),
      priceGuide: createAttributeGuide(),
    });
    const res = await plugin.authenticate({ categoryId: 'coins', title: 't', attributes: goldEagle });
    expect(res.ok).toBe(false);
    expect(res.reasons[0]).toMatch(/MS69/);
  });

  it('describes items for cards', () => {
    const p = createFixtureCoinsPlugin().presentItem!(coinAttributesSchema.parse(goldEagle));
    expect(p.subtitle).toBe('PCGS MS70 · Gold');
    expect(p.badges).toEqual(['PCGS', 'MS70', 'First Strike']);
    expect(p.facts).toContainEqual({ label: 'Metal content', value: '1.0000 ozt gold' });
  });
});
