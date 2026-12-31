/**
 * Plug-and-play categories: a second category (watches, defined right here as plain data and a
 * few functions) goes through the registry, the catalog loader and the API without any change to
 * the core or the routes, and the apps get everything they need to show it from the responses.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  activatePack,
  addToPool,
  createPack,
  DEFAULT_BUYBACK_POLICY,
  ensureSystemAccounts,
  intakeItem,
  itemCard,
  productKeyOf,
  solveWeights,
  type CategoryCatalog,
  type CategoryPlugin,
  type CoreContext,
} from '@rip/core';
import { buildApp } from '../src/app';
import { STORES, buyFrom } from '../src/buy-from';
import { loadCatalogs, lookupCatalogs, productKeysByTitle, supplierSkus } from '../src/catalog';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry, INSTALLED_CATEGORIES, type InstalledCategory } from '../src/registry';
import { OFF_BY_DEFAULT } from '../../web/scripts/three-items.mjs';
import { testIdentity } from './identity-keys';

const watchSchema = z.object({ brand: z.string(), model: z.string(), caseMm: z.number().int(), serial: z.string(), valueCents: z.string() });
type Watch = z.infer<typeof watchSchema>;

const watches: CategoryPlugin<Watch> = {
  id: 'watches',
  displayName: 'Watches',
  itemSchema: watchSchema,
  manifest: { noun: { one: 'watch', many: 'watches' } },
  async authenticate() {
    return { ok: true, method: 'serial_lookup', reasons: [], details: {}, checkedAt: new Date() };
  },
  async priceOracle(item) {
    return { cents: BigInt(item.attributes.valueCents), source: 'test', asOf: new Date() };
  },
  buybackPolicy: DEFAULT_BUYBACK_POLICY,
  shippingRules: { hazmat: false, blockedShipRegions: [] },
  presentItem: (a) => ({
    subtitle: `${a.caseMm} mm`,
    badges: [],
    facts: [{ label: 'Serial', value: a.serial }],
    display: { brand: a.brand, name: a.model },
  }),
};

const watchCatalog: CategoryCatalog<Watch> = {
  categoryId: 'watches',
  packs: [{ slug: 'watch-starter', name: 'Starter', tier: 'starter', shelf: '', priceCents: 10_000n, pool: 'starter', description: '' }],
  pools: {
    starter: [5_000, 8_000, 12_000, 30_000].map((v, i) => ({
      key: `watch-${i}`,
      title: `Test Watch ${i} 40 mm`,
      valueCents: BigInt(v),
      units: 1,
      unitAttributes: (u: number) => ({ brand: 'Test Co', model: `Model ${i}`, caseMm: 40, serial: `S${i}-${u}`, valueCents: String(v) }),
    })),
  },
};

const INSTALLED: InstalledCategory[] = [
  ...INSTALLED_CATEGORIES,
  { id: 'watches', plugin: () => watches as CategoryPlugin, catalog: async () => watchCatalog as CategoryCatalog },
];

const handle = createTestDb();
const registry = buildRegistry({}, INSTALLED);
const ctx: CoreContext = { db: handle.db, registry, seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date() };
const actor = { type: 'system', name: 'test' } as const;
const REGION = { 'x-dev-region': 'US-NC' };
let app: FastifyInstance;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
  });

  // Stock one watch pack straight from its catalog, the way the seed does.
  const spec = watchCatalog.packs[0]!;
  const units: Array<{ id: string; fmv: bigint }> = [];
  for (const c of watchCatalog.pools[spec.pool]!) {
    const { item } = await intakeItem(ctx, actor, { categoryId: 'watches', title: c.title, attributes: c.unitAttributes(0), costBasisCents: c.valueCents / 2n });
    units.push({ id: item.id, fmv: item.fmvCents! });
  }
  const band = { priceCents: spec.priceCents, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
  const solved = solveWeights(units.map((u) => u.fmv), band);
  if (!solved.ok) throw new Error(`watch pack ${spec.slug} can't reach 90%`);
  const pack = await createPack(ctx, actor, {
    slug: spec.slug, name: spec.name, categoryId: 'watches', tier: spec.tier, ...band,
  });
  await addToPool(ctx, actor, pack.id, units.map((u, i) => ({ itemId: u.id, weight: solved.weights[i]! })));
  await activatePack(ctx, actor, pack.id);
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe('plug-and-play categories', () => {
  it('keeps catalog variants distinct on receipts and their stored keys unchanged', async () => {
    const labels = new Map<string, string>();
    const repeated = new Set<string>();
    const bullion = new Set<string>();
    const earlier = new Map([
      ['mac-mini', 'Desktop'],
      ['2000000058252', 'Golf balls'],
      ['2580296', 'Single shade · Lip gloss'],
    ]);
    for (const { categoryId, pools } of await lookupCatalogs(registry)) {
      for (const p of Object.values(pools).flat()) {
        const attributes = p.unitAttributes(0) as Record<string, unknown>;
        const card = itemCard(ctx, { categoryId, id: p.key, title: p.title, attributes, photos: [], photoCredit: null, fmvCents: p.valueCents });
        const { label, fullLabel } = card.display;
        const brand = String(attributes.brand ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (brand && (label.match(new RegExp(`(?<![\\p{L}\\p{N}])${brand}(?![\\p{L}\\p{N}])`, 'giu'))?.length ?? 0) > 1) repeated.add(label);
        if (categoryId === 'gold' && label !== p.title) bullion.add(label);
        expect(labels.get(fullLabel) ?? p.key, fullLabel).toBe(p.key);
        labels.set(fullLabel, p.key);
        const facts = attributes.confirmed as Record<string, string> | undefined;
        for (const value of [...Object.values(facts ?? {}), attributes.shade !== 'Single shade' && attributes.shade, !attributes.model && attributes.size, attributes.spec, attributes.vialSize, attributes.sizeMl && `${attributes.sizeMl} ml`]) {
          if (value) expect(fullLabel.toLowerCase(), p.key).toContain(String(value).toLowerCase());
        }
        expect(fullLabel, p.key).not.toMatch(/\b(SKU|unspecified)\b/i);
        expect(fullLabel).not.toMatch(/· Other\b|Single shade|Full size|Apple I(Phone|Mac|Pad)\b/);
        if (label.includes('KIT Launch Monitor')) expect(label).toBe('Full Swing KIT Launch Monitor + Full Swing Software');
        if (label.includes("Charlotte's Palette")) expect(fullLabel).toContain('Denim Dimension');
        if (label.includes('Z-Star Diamond 3')) expect(fullLabel).toContain('12 balls');
        else if (label.includes('Z-Star')) expect(fullLabel).not.toContain('12 balls');
        if (attributes.brand === 'BOBBI BROWN') expect(fullLabel).toContain('0.2 oz');
        if (attributes.model && !/\bmedium\b/i.test(String(attributes.model))) {
          expect(card.display.detail).not.toMatch(/\bmedium\b/i);
          expect(card.facts).not.toContainEqual({ label: 'Size', value: 'Medium' });
        }
        if (attributes.retailerSku) {
          expect(card.facts).not.toContainEqual({ label: 'SKU', value: attributes.retailerSku });
        }
        const sku = String(attributes.retailerSku);
        if (earlier.has(sku)) {
          const field = categoryId === 'makeup' ? 'size' : 'spec';
          expect(facts?.[field]).toBeTruthy();
          const old = itemCard(ctx, { categoryId, id: p.key, title: p.title, attributes: { ...attributes, confirmed: undefined }, photos: [], photoCredit: null, fmvCents: p.valueCents });
          expect(old.subtitle).toBe(earlier.get(sku));
          expect(productKeyOf(old)).toBe(productKeyOf(card));
          expect(old.display.fullLabel).not.toBe(fullLabel);
          const corrected = itemCard(ctx, { categoryId, id: p.key, title: p.title, attributes: { ...attributes, confirmed: { [field]: 'Correction' } }, photos: [], photoCredit: null, fmvCents: p.valueCents });
          expect(corrected.display.fullLabel).toContain('Correction');
          expect(productKeyOf(corrected)).toBe(productKeyOf(card));
          earlier.delete(sku);
        }
        if (attributes.retailerSku === 'vision-pro') {
          expect(label).toBe('Apple Vision Pro');
          expect(productKeyOf(card)).toBe('["tech","Apple Vision Pro","Headset",[]]');
        }
      }
    }
    expect(earlier.size).toBe(0);
    // These product lines and collaborations include the maker's name in the title.
    expect(repeated).toEqual(new Set([
      'Dior Miss Dior Blooming Bouquet',
      'Burberry My Burberry Black',
      'Half Magic Overcompensating x Half Magic Set',
      'Fenty Beauty The Fenty Beauty Lip Vault 10-Piece Gloss + Liner Gift Set',
      'Dior Rouge Dior On Stage Ink Blur Matte Liquid Lipstick',
      'Dior Rouge Dior Forever Liquid Sequin Duo',
      'Full Swing KIT Launch Monitor + Full Swing Software',
      'LEGO Nike Dunk x LEGO Set',
      'LEGO Nike Air Force 1 x LEGO Set',
      'LEGO Nike Air Max 95 x LEGO Set',
    ]));
    expect(bullion.size).toBe(0);
  });

  it('serves every category manifest, with defaults for what a category leaves out', async () => {
    const res = await app.inject({ method: 'GET', url: '/categories', headers: REGION });
    expect(res.statusCode).toBe(200);
    const all = res.json().categories as Array<{ id: string; rippable: boolean }>;
    // Every installed category is live except gaming, which is off by default; all but designer bags and gold can be opened.
    expect(all.map((c) => c.id)).toEqual(INSTALLED.filter((c) => c.id !== 'gaming').map((c) => c.id));
    expect(all.filter((c) => c.rippable).map((c) => c.id)).toEqual(['fragrances', 'makeup', 'wallets', 'tech', 'golf', 'lego', 'watches']);
    expect(all.filter((c) => ['fragrances', 'watches'].includes(c.id))).toEqual([
      {
        id: 'fragrances',
        displayName: 'Fragrances',
        noun: { one: 'bottle', many: 'bottles' },
        shelves: [
          { id: 'him', label: 'For Him' },
          { id: 'her', label: 'For Her', palette: 'rose' },
        ],
        art: 'bottle',
        chaseNoun: { one: 'chase item', many: 'chase items' },
        rippable: true,
      },
      { id: 'watches', displayName: 'Watches', noun: { one: 'watch', many: 'watches' }, shelves: [], art: 'object', chaseNoun: { one: 'chase item', many: 'chase items' }, rippable: true },
    ]);
  });

  it('lists the new category’s packs with its manifest, a shelf and display fields', async () => {
    const res = await app.inject({ method: 'GET', url: '/packs', headers: REGION });
    const body = res.json();
    expect(body.categories.map((c: { id: string }) => c.id)).toEqual(INSTALLED.filter((c) => c.id !== 'gaming').map((c) => c.id));
    const pack = body.packs.find((p: { slug: string }) => p.slug === 'watch-starter');
    expect(pack).toMatchObject({ categoryId: 'watches', shelf: '', audience: 'him' });
    expect(pack).toMatchObject({ shelfLabel: 'Watches', palette: 'standard' });
    const her = body.packs.find((p: { shelf: string }) => p.shelf === 'her');
    if (her) expect(her).toMatchObject({ shelfLabel: 'For Her', palette: 'rose', audience: 'her' });
    expect(pack.topItems[0].display).toEqual({
      brand: 'Test Co',
      name: 'Model 3',
      label: 'Test Co Model 3',
      fullLabel: 'Test Co Model 3 · 40 mm',
      detail: '40 mm',
      highlight: null,
      scale: 0.85,
      heightCm: null,
      aspect: null,
      art: { kind: 'object', hints: {} },
    });
  });

  it('keeps packs on their category’s shelves', async () => {
    await expect(
      createPack(ctx, actor, { slug: 'watch-bad', name: 'Bad', categoryId: 'watches', tier: 'starter', shelf: 'her', priceCents: 100n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 }),
    ).rejects.toThrow(/one shelf/);
    await expect(
      createPack(ctx, actor, { slug: 'frag-bad', name: 'Bad', categoryId: 'fragrances', tier: 'starter', shelf: 'kids', priceCents: 100n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 }),
    ).rejects.toThrow(/him, her/);
    const her = await createPack(ctx, actor, { slug: 'frag-her', name: 'Her', categoryId: 'fragrances', tier: 'starter', shelf: 'her', priceCents: 100n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
    expect(her.shelf).toBe('her');
    const him = await createPack(ctx, actor, { slug: 'frag-default', name: 'Default', categoryId: 'fragrances', tier: 'starter', priceCents: 100n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
    expect(him.shelf).toBe('him');
  });

  it('loads and checks every installed catalog', async () => {
    const catalogs = await loadCatalogs(registry, INSTALLED);
    expect(catalogs.map((c) => c.categoryId)).toEqual(['fragrances', 'makeup', 'bags', 'wallets', 'tech', 'golf', 'lego', 'gold', 'gaming', 'watches']);
    const byTitle = productKeysByTitle(catalogs);
    expect(byTitle.get('Test Watch 2 40 mm')).toBe('watch-2');

    const broken: InstalledCategory = { id: 'watches', plugin: () => watches as CategoryPlugin, catalog: async () => ({ ...watchCatalog, packs: [{ ...watchCatalog.packs[0]!, shelf: 'him' }] }) as CategoryCatalog };
    await expect(loadCatalogs(registry, [broken])).rejects.toThrow(/shelf "him"/);
  });

  it('rejects a category whose manifest is malformed', () => {
    const bad = { ...watches, manifest: { shelves: [{ id: 'Bad Id', label: '' }] } } as CategoryPlugin;
    expect(() => buildRegistry({}, [{ id: 'watches', plugin: () => bad }])).toThrow(/bad id "Bad Id"/);
  });
});

it('the web build leaves out exactly the categories that are off by default', () => {
  expect(OFF_BY_DEFAULT).toEqual(buildRegistry({}).list().filter((c) => c.defaultEnabled === false).map((c) => c.id));
});

describe('where ops buy a won item', () => {
  it('links every fragrance product to its FragranceNet item number', async () => {
    const catalogs = await loadCatalogs(buildRegistry({}), INSTALLED_CATEGORIES.filter((c) => c.id === 'fragrances'));
    const skus = supplierSkus(catalogs);
    const from = (productKey: string | null, title = 'T') => buyFrom({ categoryId: 'fragrances', title, productKey, attributes: {} }, skus);
    // Item #480480 is Alien Hypersense EDP 3 oz on fragrancenet.com (checked 2026-12-13): the search opens that page.
    expect(from('mugler-alien-hypersense-edp-90')).toEqual({ store: 'FragranceNet', itemNumber: '480480', url: 'https://www.fragrancenet.com/search?search=480480' });
    // No item number: a search by name.
    expect(from(null, 'Dior Sauvage EDT 100 ml')).toMatchObject({ itemNumber: null, url: 'https://www.fragrancenet.com/search?search=Dior%20Sauvage%20EDT%20100%20ml' });
    const keys = new Set(Object.values(catalogs[0]!.pools).flat().map((c) => c.key));
    expect([...keys].filter((k) => !skus.has(k))).toEqual([]);
  });

  it('every other category names its own store, item number and link, never FragranceNet', async () => {
    const catalogs = await loadCatalogs(buildRegistry({}), INSTALLED_CATEGORIES.filter((c) => c.id !== 'fragrances'));
    const seen = new Map<string, number>();
    for (const c of catalogs) {
      for (const p of Object.values(c.pools).flat()) {
        const attributes = p.unitAttributes(0) as Record<string, unknown>;
        const from = buyFrom({ categoryId: c.categoryId, title: p.title, productKey: p.key, attributes }, new Map());
        expect(from, p.key).toMatchObject({ store: STORES[attributes.retailer as string]?.name, itemNumber: attributes.retailerSku });
        expect(from!.url, p.key).toMatch(/^https:\/\/(www\.|direct\.|store\.|shop\.|stores\.)?(apple|target|pgatoursuperstore|lego|sephora|ulta|nordstrom|ekster|jmbullion|nintendo|gamestop|playstation|xbox|logitechg|funko|razer|powera|stoneagegamer|gloriousgaming|8bitdo|keychron|steelseries|retrofighters|centralcomputer|colamco|videogamesnewyork|horiusa|estarland|ultrapro|miniaturemarket|microcenter|antonline|asmodee|hyte|electronicexpress)\.com\//);
        seen.set(c.categoryId, (seen.get(c.categoryId) ?? 0) + 1);
      }
    }
    expect([...seen.keys()]).toEqual(expect.arrayContaining(['lego', 'tech', 'golf', 'makeup', 'wallets']));
  });

  it('links directly to exact Apple part numbers and Ekster colours', () => {
    expect(STORES.apple!.url('MFHP4LL/A')).toBe('https://www.apple.com/shop/product/mfhp4ll/a');
    expect(STORES.apple!.url('vision-pro')).toBe('https://www.apple.com/apple-vision-pro/');
    expect(STORES.ekster!.url('ekster-wallet:41568912441407')).toBe('https://www.ekster.com/products/ekster-wallet?variant=41568912441407');
    expect(STORES.antonline!.url('Sony/Accessories/Gaming_Accessories/Gaming_Controllers/1534258')).toBe('https://www.antonline.com/Sony/Accessories/Gaming_Accessories/Gaming_Controllers/1534258');
    expect(STORES.antonline!.url('PlayStation 5')).toBe('https://www.antonline.com/PlayStation_5');
    expect(STORES.razer!.url('RZ01-04000100-R3U1')).toBe('https://www.razer.com/search/RZ01-04000100-R3U1');
    expect(STORES.stoneagegamer!.url('SAG00GBA4STAND[3D-C4]')).toBe('https://stoneagegamer.com/search.php?search_query=SAG00GBA4STAND%5B3D-C4%5D');
    expect(STORES['8bitdo']!.url('80GL02')).toBe('https://shop.8bitdo.com/search?q=80GL02');
    expect(STORES.powera!.url('p/nintendo/nintendo-accessories/nintendo-switch-joy-con-comfort-grip-red-1501856-01/')).toBe('https://www.powera.com/p/nintendo/nintendo-accessories/nintendo-switch-joy-con-comfort-grip-red-1501856-01/');
    expect(STORES.glorious!.url('/products/model-o-eternal')).toBe('https://www.gloriousgaming.com/products/model-o-eternal');
    expect(STORES.estarland!.url('made-up-product-name-123456')).toBe('https://www.estarland.com/made-up-product-name-123456');
    expect(STORES.retrofighters!.url('our-collection/made-up-pad/?attribute_pa_color=orange')).toBe('https://retrofighters.com/our-collection/made-up-pad/?attribute_pa_color=orange');
    expect(STORES.hori!.url('split-pad-compact-light-gray-yellow-for-nintendo-switch/')).toBe('https://stores.horiusa.com/split-pad-compact-light-gray-yellow-for-nintendo-switch/');
    expect(STORES.hyte!.url('store/hg10/hs-hyte-001')).toBe('https://hyte.com/store/hg10/hs-hyte-001');
    expect(STORES.electronicexpress!.url('catalog/568490/switch-2-pro-controller-black')).toBe('https://www.electronicexpress.com/catalog/568490/switch-2-pro-controller-black');
    expect(STORES.steelseries!.url('gaming-mice/rival-3')).toBe('https://steelseries.com/gaming-mice/rival-3');
  });

  it('links clubs and LEGO sets and keeps the number for unknown stores', () => {
    const from = (attributes: Record<string, unknown>) => buyFrom({ categoryId: 'golf', title: 'T', productKey: null, attributes }, new Map());
    expect(from({ retailer: 'pgatss', retailerSku: '2000000062265', spec: 'Right-handed · 34 in' })).toEqual({
      store: 'PGA TOUR Superstore', itemNumber: '2000000062265', url: 'https://www.pgatoursuperstore.com/search?q=2000000062265',
    });
    expect(from({ retailer: 'lego', retailerSku: '42210', spec: 'Set 42210' })).toEqual({ store: 'LEGO', itemNumber: '42210', url: 'https://www.lego.com/en-us/search?q=42210' });
    expect(from({ retailer: 'brand', retailerSku: 'X1' })).toEqual({ store: 'brand', itemNumber: 'X1', url: null });
    expect(from({})).toBeNull();
  });
});
