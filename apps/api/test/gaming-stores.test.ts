// Gaming's stores, from pieces of their real pages of 2026-12-31 (gaming-pages/): what counts as in stock, and all that doesn't.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import catalog from '../../../packages/categories/gaming/data/catalog.json' with { type: 'json' };
import { asksForHuman, GAMING_READERS, readGaming, saysGone, stoneAgeOptions, type Ours } from '../../../tools/stock-check/gaming.mjs';
import { buildFeed, ldBlocks, readLd } from '../../../tools/stock-check/lib.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const pages = JSON.parse(read('../../../tools/stock-check/gaming-pages.json')) as Record<string, Ours>;
const products = Object.entries(catalog.products);
const STONE = 'g-hyperkin-supaboy-portable-super-nes-console-crimson';
const KEYS = {
  colamco: 'g-koss-sb45-usb-gaming-headset',
  centralcomputer: 'g-microsoft-xbox-nano-controller-white',
  steelseries: 'g-steelseries-aerox-3-gaming-mouse-snow',
  retrofighters: 'g-retro-fighters-d6-dreamcast-black',
  videogamesnewyork: 'g-pixelheart-andro-dunos-2-nintendo-switch',
  stoneagegamer: STONE,
  miniaturemarket: 'g-alderac-entertainment-group-number-drop-tabletop',
  powera: 'g-powera-wired-controller-for-xbox-series-x-s-black',
};
type Store = keyof typeof KEYS;
const STORES = Object.keys(KEYS) as Store[];
const html = Object.fromEntries(STORES.map((s) => [s, read(`gaming-pages/${s}.html`)])) as Record<Store, string>;
/** Our product's page there, changed. `$`-free: the new text is taken as it is. */
const at = (store: Store, ...changes: Array<[string | RegExp, string]>) => {
  let page = html[store];
  for (const [from, to] of changes) {
    const next = page.replaceAll(typeof from === 'string' ? from : new RegExp(from, 'g'), () => to);
    expect(next, `${store}: ${String(from)}`).not.toBe(page);
    page = next;
  }
  return page;
};
const say = (store: Store, page = html[store], ours: Ours = pages[KEYS[store]]!) => {
  const r = readGaming(store, { url: ours.url, text: page }, ours);
  return r.status !== 'ok' ? r.status : `${r.inStock ? 'in stock' : 'not in stock'}${r.currentCents === null ? '' : ` ${r.currentCents}`}`;
};
const LD: Store[] = ['colamco', 'centralcomputer', 'steelseries', 'retrofighters', 'videogamesnewyork'];
/** Its product data, changed. */
const ld = (store: Store, change: (product: Record<string, unknown>, offer: Record<string, unknown>) => void) =>
  html[store].replace(/(<script type="?application\/ld\+json"?>)([\s\S]*?)(<\/script>)/, (_, open: string, text: string, close: string) => {
    const json = JSON.parse(text) as Record<string, unknown>;
    const product = (Array.isArray(json['@graph']) ? json['@graph'][0] : json) as Record<string, unknown>;
    if (Array.isArray(product.offers)) product.offers = (product.offers as unknown[])[0];
    change(product, product.offers as Record<string, unknown>);
    return open + JSON.stringify(json) + close;
  });
const PRICE: Record<Store, number> = { colamco: 3569, centralcomputer: 4999, steelseries: 0, retrofighters: 0, videogamesnewyork: 0, stoneagegamer: 12999, miniaturemarket: 1999, powera: 0 };
for (const s of STORES) PRICE[s] ||= catalog.products[KEYS[s] as keyof typeof catalog.products].costCents;

// Prices on these pages are good until a day in 2027.
beforeAll(() => void vi.useFakeTimers({ now: new Date('2026-12-31T19:00:00Z'), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

describe('every product', () => {
  it('has its page, at a store the check reads, and the store’s own number for it', () => {
    expect(Object.keys(pages).sort()).toEqual(products.map(([key]) => key).sort());
    expect(new Set(products.map(([, p]) => p.retailer))).toEqual(new Set(Object.keys(GAMING_READERS)));
    for (const [key, p] of products) {
      expect(pages[key]!.url, key).toMatch(/^https:\/\//);
      expect(p.retailer === 'stoneagegamer' ? pages[key]!.id : pages[key]!.sku, key).toBeTruthy();
    }
    const same = products.map(([key, p]) => [p.retailer, pages[key]!.sku ?? pages[key]!.id, pages[key]!.option].join('|'));
    expect(same.filter((x, i) => same.indexOf(x) !== i)).toEqual([]);
  });

  it('is worth what its store sells it for, to the dollar, and is no loose lithium battery', () => {
    expect(products.filter(([, p]) => p.valueCents !== Math.ceil(p.costCents / 100) * 100).map(([key]) => key)).toEqual([]);
    const out = /\bbatter(y|ies)\b|power bank|charging (station|stand) for (xbox|meta quest)|play & charge/i;
    expect(products.filter(([, p]) => out.test(p.product)).map(([, p]) => p.product)).toEqual([]);
  });
});

describe('every store', () => {
  it('has our product in stock, at the price it sells for today and not the one beside it', () => {
    expect(STORES.map((s) => `${s}: ${say(s)}`)).toEqual(STORES.map((s) => `${s}: in stock ${PRICE[s]}`));
  });

  it('is only believed about our product, and on its own site', () => {
    for (const s of STORES) {
      const ours = pages[KEYS[s]]!;
      expect(say(s, html[s], { ...ours, ...(s === 'stoneagegamer' ? { id: '1' } : { sku: 'X1' }) }), s).toBe('notfound');
      const elsewhere = new URL(ours.url);
      elsewhere.hostname = 'example.com';
      expect(readGaming(s, { url: elsewhere.href, text: html[s] }, ours).status, s).toBe('error');
    }
  });

  it('means "gone" by an ordinary page of its own elsewhere, not by a closed door', () => {
    for (const s of STORES) {
      const ours = pages[KEYS[s]]!;
      const site = new URL(ours.url).origin;
      const led = (path: string, text = html[s]) => readGaming(s, { url: site + path, text }, ours).status;
      expect([led('/'), led('/some-category/'), led('/another-product.html')], s).toEqual(['notfound', 'notfound', 'notfound']);
      // The same for "no such page": the store's own word, not another site's.
      const answer = (url: string, status: number) => saysGone({ url, status }, ours.url).status;
      expect([answer(ours.url, 404), answer(`${site}/404.html`, 410), answer('https://example.com/', 404), answer('https://example.com/', 410), answer('', 404)], s).toEqual(['notfound', 'notfound', 'error', 'error', 'error']);
      expect([led('/maintenance'), led('/login'), led('/sorry.html'), led('/', '<title>We’ll be back soon</title>'), led('/', `<title>Down for maintenance</title>${html[s]}`), led('/', '')], s).toEqual(Array(6).fill('error'));
      // The same address, and nothing to read there: the last reading counts.
      for (const text of ['', '<p>Down for maintenance</p>', '<title>Product not found</title>']) expect(say(s, text), s).toBe('error');
    }
  });

  it('is left when it asks whether we are a person', () => {
    const asked = 'https://www.powera.com/p/a-challenge/';
    for (const text of ['<title>Just a moment...</title>', '<title>Attention Required! | Cloudflare</title>', '<title>Are you human?</title>', '<title>One moment</title><h1>Verify you are human</h1>', '<p>Please confirm you are not a robot</p>', '<script>window._cf_chl_opt={}</script>', '<div id="px-captcha"></div>']) expect(asksForHuman({ url: asked, text }, asked), text).toBe(true);
    expect(asksForHuman({ url: 'https://www.powera.com/captcha', text: '' }, 'https://www.powera.com/p/a/')).toBe(true);
    for (const s of STORES) expect(asksForHuman({ url: pages[KEYS[s]]!.url, text: `${html[s]}<form>Verify you are human</form>` }, pages[KEYS[s]]!.url), s).toBe(false);
    expect(asksForHuman({ url: asked, text: `<title>Are you human?</title>${html.powera}` }, asked)).toBe(true);
    expect(asksForHuman({ url: asked, text: '<title>A Challenge</title>' }, asked)).toBe(false);
  });

  it('may say no without a price: that alone is sent, even from a store read too little', () => {
    const products = [{ key: 'a', retailer: 'powera', valueCents: 100, onlyInStock: true, salePriced: true }, { key: 'b', retailer: 'powera', valueCents: 100, onlyInStock: true, salePriced: true }];
    const no = { status: 'ok', regularCents: null, currentCents: null, inStock: false, why: 'sold out' } as const;
    const { rows } = buildFeed({ products, reads: { a: { ...no, readAfter: 1 }, b: { status: 'ok', regularCents: 100, currentCents: 100, inStock: true, readAfter: 2 } } });
    expect(rows).toEqual([{ key: 'a', inStock: false, source: 'store-check:powera', asOf: '+1' }, expect.objectContaining({ key: 'b', retailCents: 100 })]);
  });
});

describe('how many are left', () => {
  /** Each number a store gives, set to `n`. */
  const counts: Record<string, (n: string) => string> = {
    'PowerA, on hand': (n) => say('powera', at('powera', [/data-onhand="\d+"/, `data-onhand="${n}"`])),
    'Colamco, available': (n) => say('colamco', at('colamco', ['>83<', `>${n}<`])),
    'Videogames New York, on hand': (n) => say('videogamesnewyork', at('videogamesnewyork', [/"available_on_hand":\d+/, `"available_on_hand":${n}`])),
    'Videogames New York, to sell': (n) => say('videogamesnewyork', at('videogamesnewyork', [/"available_to_sell":\d+/, `"available_to_sell":${n}`])),
    'Stone Age Gamer, stock': (n) => say('stoneagegamer', at('stoneagegamer', ['"stock":null', `"stock":${n}`])),
    'Retro Fighters, a colour': (n) => say('retrofighters', at('retrofighters', [/max_qty&quot;: \d+/, `max_qty&quot;: ${n}`])),
    'Retro Fighters, as words': (n) => say('retrofighters', at('retrofighters', [/max_qty&quot;: \d+/, `max_qty&quot;: &quot;${n}&quot;`])),
    'Retro Fighters, no colours': (n) => say('retrofighters', read('gaming-pages/retrofighters-simple.html').replace('max="787"', `max="${n}"`), pages['g-retro-fighters-jab-wired-controller-for-nes-pc-and-mac']),
    'Miniature Market, to one person': (n) => say('miniaturemarket', at('miniaturemarket', ['max="21"', `max="${n}"`])),
    // All its shops together.
    'Central Computer': (n) => {
      const shops = [Number(n) > 1 ? 2 : 0, 0, Number(n) > 1 ? String(Number(n) - 2) : n, 0, 0];
      return say('centralcomputer', html.centralcomputer.replace(/"instock">\d</g, () => `"instock">${shops.shift()}<`));
    },
  };
  it('is enough from five', () => {
    for (const [name, left] of Object.entries(counts)) expect(['0', '4', '5'].map((n) => left(n).replace(/ \d+$/, '')), name).toEqual(['not in stock', 'not in stock', 'in stock']);
  });
  it('is no answer where the store always says it and now doesn’t, or not in a number', () => {
    const { 'Stone Age Gamer, stock': _none, 'Retro Fighters, as words': _words, ...always } = counts;
    for (const [name, left] of Object.entries(always)) expect(left('&quot;?&quot;'.replaceAll('&quot;', name.startsWith('Videogames') ? '"' : name.startsWith('Retro Fighters, a') ? '&quot;' : '')), name).toBe('error');
    for (const [store, from] of [['powera', /data-onhand="\d+"/], ['colamco', 'quantity_available'], ['centralcomputer', 'id="store_disp"'], ['centralcomputer', 'Inventory_centent'], ['miniaturemarket', 'max="21"'], ['videogamesnewyork', /"available_on_hand":\d+,/], ['videogamesnewyork', /"available_to_sell":\d+,/], ['retrofighters', /, &quot;max_qty&quot;: \d+/]] as Array<[Store, string | RegExp]>) expect(say(store, at(store, [from, ''])), `${store} ${from}`).toBe('error');
  });
  it('is the count of our product: PowerA’s limit to one person, and another table of Central’s, are nothing to it', () => {
    expect(say('powera', at('powera', ['data-max-qty="5"', 'data-max-qty="1"']))).toBe(`in stock ${PRICE.powera}`);
    expect(say('centralcomputer', `${at('centralcomputer', [/"instock">\d</, '"instock">0<'])}<div class="Inventory_centent"><div class="instock">9</div></div>`)).toBe('not in stock 4999');
  });
});

describe('stores whose product data says it', () => {
  it('count only an ordinary offer: new, in dollars, from the store itself, to anyone, once', () => {
    for (const s of LD) {
      const offer = (change: Record<string, unknown>) => say(s, ld(s, (_, o) => Object.assign(o, change)));
      expect(offer({ itemCondition: 'https://schema.org/RefurbishedCondition' }), s).toBe('not in stock');
      expect(offer({ itemCondition: 'https://schema.org/UsedCondition' }), s).toBe('not in stock');
      expect(offer({ seller: { name: 'Third Party Outlet' } }), s).toBe('not in stock');
      expect(offer({ validForMemberTier: { name: 'Exclusive' } }), s).toBe('not in stock');
      expect(offer({ availableDeliveryMethod: 'https://schema.org/OnSitePickup' }), s).toBe('not in stock');
      expect(offer({ priceSpecification: { '@type': 'UnitPriceSpecification', price: 12, billingDuration: 'P1M' } }), s).toBe('not in stock');
      for (const word of ['OutOfStock', 'BackOrder', 'PreOrder', 'LimitedAvailability', 'InStoreOnly']) expect(offer({ availability: `https://schema.org/${word}` }), `${s} ${word}`).toMatch(/^not in stock/);
      expect(offer({ availability: 'https://schema.org/OutOfStock', price: undefined }), s).toBe('not in stock');
      expect(say(s, ld(s, (p, o) => { delete o.itemCondition; p.itemCondition = 'https://schema.org/RefurbishedCondition'; })), s).toBe('not in stock');
      expect(offer({ priceSpecification: [{ '@type': 'UnitPriceSpecification', price: PRICE[s] / 100, priceCurrency: 'USD', priceType: 'https://schema.org/MemberPrice' }] }), s).toBe('not in stock');
      // Nothing to go by.
      for (const word of [undefined, '', 'https://schema.org/Purchasable']) expect(offer({ availability: word }), `${s} ${word}`).toBe('error');
      expect(offer({ itemCondition: 'Open box' }), s).toBe('error');
      expect([offer({ priceValidUntil: '2026-12-29' }), offer({ priceValidUntil: '2026-12-31' }), offer({ priceValidUntil: 'soon' })], s).toEqual(['error', `in stock ${PRICE[s]}`, 'error']);
      expect(offer({ priceSpecification: [{ price: PRICE[s] / 100, priceCurrency: 'USD', validThrough: '2020-12-01' }] }), s).toBe('error');
      expect(offer({ priceCurrency: 'CAD' }), s).toBe('error');
      expect(offer({ price: 'call us' }), s).toBe('error');
      expect(offer({ url: 'https://example.com/other' }), s).toBe('error');
      expect(offer({ sku: 'other' }), s).toBe('error');
      expect(offer({ '@type': 'AggregateOffer', lowPrice: 15, highPrice: 54 }), s).toBe('error');
      expect(offer({ eligibleRegion: 'US-CA' }), s).toBe('error');
      expect(offer({ priceSpecification: [{ '@type': 'UnitPriceSpecification', price: 1, priceCurrency: 'USD' }] }), s).toBe('error');
    }
    // Two that always say "new": of one that stops saying it we know nothing.
    for (const s of ['colamco', 'videogamesnewyork'] as const) expect(say(s, ld(s, (_, o) => delete o.itemCondition)), s).toBe('error');
  });

  it('take one product’s one offer, never a related item’s or a used one beside it', () => {
    for (const s of LD) {
      expect(say(s, ld(s, (p, o) => (p.offers = [o, { ...o, price: 22 }]))), s).toBe('error');
      expect(say(s, ld(s, (p, o) => (p.offers = [{ ...o, price: undefined, availability: 'https://schema.org/OutOfStock' }, { ...o, itemCondition: 'https://schema.org/UsedCondition', price: 12 }]))), s).toBe('not in stock');
      const other = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', sku: 'other', offers: { '@type': 'Offer', price: 88 } })}</script>`;
      expect(say(s, other + html[s]), s).toBe('error');
      expect(say(s, ld(s, (p) => delete p.sku)), s).toBe('error');
    }
  });

  it('must say the same everywhere on the page', () => {
    const cents = { colamco: '35.69</span>', centralcomputer: 'amount" content="49.99"', videogamesnewyork: '"value":' } as const;
    expect(say('colamco', at('colamco', [cents.colamco, '40.00</span>']))).toBe('error');
    expect(say('centralcomputer', at('centralcomputer', [cents.centralcomputer, 'amount" content="59.99"']))).toBe('error');
    expect(say('videogamesnewyork', at('videogamesnewyork', [/"value":[\d.]+/, '"value":1.5']))).toBe('error');
    // Rival 3 Wireless Gen 2 Lavender: $49.98 in one place, $59.99 in another.
    expect(say('steelseries', at('steelseries', [/c_discountedProductPrice\\":[\d.]+/, 'c_discountedProductPrice\\":159.99']))).toBe('error');
    expect(say('steelseries', at('steelseries', ['c_discountedProductPrice', 'c_other']))).toBe('error');
    expect(say('retrofighters', at('retrofighters', [/display_price&quot;: [\d.]+/, 'display_price&quot;: 1.5']))).toBe('error');
  });

  it('Colamco: its box says "limited stock" where its data says InStock; related items say it too, and don’t count', () => {
    expect(say('colamco', at('colamco', ['in_stock text-success', 'text-stock-limited'], ['>IN STOCK<', '>LIMITED STOCK<']))).toBe('not in stock 3569');
    expect(say('colamco', at('colamco', ['>IN STOCK<', '>LIMITED STOCK<']))).toBe('not in stock 3569');
    expect(say('colamco', at('colamco', ['product-stock-chip', 'other-chip']))).toBe('error');
    expect(say('colamco', `${html.colamco}<li class=similar-card><span class="chip-stamp product-stock-chip text-stock-limited">LIMITED STOCK</span></li>`)).toBe('in stock 3569');
    expect(say('colamco', at('colamco', ['>IN STOCK<', '>BACKORDER<']))).toBe('not in stock 3569');
    expect(say('colamco', at('colamco', ['>IN STOCK<', '>READY<']))).toBe('error');
    expect(say('colamco', at('colamco', ['>Add to cart<', '>Notify me<']))).toBe('not in stock 3569');
    expect(say('colamco', at('colamco', ['btn-add-to-cart', 'btn-x']))).toBe('error');
    expect(say('colamco', at('colamco', ['product-buybox', 'x']))).toBe('error');
  });

  it('Central Computer, Videogames New York and Retro Fighters: a working "Add to Cart", and enough of it', () => {
    expect(say('centralcomputer', at('centralcomputer', ['content="in stock"', 'content="out of stock"']))).toBe('not in stock 4999');
    expect(say('centralcomputer', at('centralcomputer', ['id="product-addtocart-button"', 'id="product-addtocart-button" disabled=""']))).toBe('not in stock 4999');
    expect(say('centralcomputer', at('centralcomputer', ['<span>Add to Cart</span>', '<span>Pre-Order</span>']))).toBe('not in stock 4999');
    const vg = `not in stock ${PRICE.videogamesnewyork}`;
    for (const [from, to] of [['"instock":true', '"instock":false'], ['"purchasable":true', '"purchasable":false'], ['"stock_message":null', '"stock_message":"Pre-order only"'], ['value="Add to Cart"', 'value="Pre-Order Now"'], ['id="form-action-addToCart"', 'id="form-action-addToCart" style="display:none"']] as Array<[string | RegExp, string]>) expect(say('videogamesnewyork', at('videogamesnewyork', [from, to])), to).toBe(vg);
    const rf = `not in stock ${PRICE.retrofighters}`;
    for (const [from, to] of [['is_in_stock&quot;: true', 'is_in_stock&quot;: false'], ['is_purchasable&quot;: true', 'is_purchasable&quot;: false'], ['variation_is_visible&quot;: true', 'variation_is_visible&quot;: false'], ['backorders_allowed&quot;: false', 'backorders_allowed&quot;: true'], ['>Add to cart<', '>Pre-Order Now<']] as Array<[string | RegExp, string]>) expect(say('retrofighters', at('retrofighters', [from, to])), to).toBe(rf);
    expect(say('retrofighters', at('retrofighters', [`&quot;${pages[KEYS.retrofighters]!.sku}&quot;`, '&quot;other&quot;']))).toBe('error');
  });

  it('SteelSeries: its page may say it can’t be ordered, or that another price counts now', () => {
    const steel = (...changes: Array<[string | RegExp, string]>) => say('steelseries', at('steelseries', ...changes));
    expect(steel(['\\"orderable\\":true', '\\"orderable\\":false'])).toBe('not in stock 6999');
    expect(steel(['\\"orderable\\":true', '\\"canOrder\\":true'])).toBe('error');
    expect(steel([/69\.99,(\\+)"isCurrent\\+":true/, '29.99,\\\\\\"isCurrent\\\\\\":true'])).toBe('error');
    expect(steel(['\\"id\\":\\"62603\\"', '\\"id\\":\\"62604\\"'])).toBe('error');
    // Some of its pages have neither.
    expect(steel([/,\\"c_lowestPricesInLastMonth.*(?=\}")/, ''])).toBe('in stock 6999');
  });

  it('Retro Fighters: one thing with no colours says it in its own form; a page that lost its colours says nothing', () => {
    const key = 'g-retro-fighters-jab-wired-controller-for-nes-pc-and-mac';
    const page = read('gaming-pages/retrofighters-simple.html');
    const simple = (from: string, to: string) => say('retrofighters', page.replaceAll(from, to), pages[key]);
    expect(simple('', '')).toBe('in stock 2499');
    expect(simple('>In stock<', '>Out of stock<')).toBe('not in stock 2499');
    expect(simple('class="stock in-stock"', 'class="other"')).toBe('error');
    expect(simple('product-type-simple', 'product-type-variable')).toBe('error');
    expect(simple('name="quantity"', 'name="other"')).toBe('error');
    expect(say('retrofighters', at('retrofighters', ['data-product_variations', 'data-colours'], ['is_in_stock&quot;: true', 'is_in_stock&quot;: false']))).toBe('error');
    expect(say('retrofighters', at('retrofighters', ['class="variations_form cart"', 'class="new_variations_form cart"'], ['is_in_stock&quot;: true', 'is_in_stock&quot;: false']))).toBe(`not in stock ${PRICE.retrofighters}`);
    expect(say('retrofighters', at('retrofighters', ['class="variations_form cart"', 'class="x"']))).toBe('error');
  });

  it('tags without quotes count for Colamco only: Apple and PGA TOUR Superstore are read as before', () => {
    const block = (price: string, tag: string) => `<script type=${tag}>${JSON.stringify({ '@type': 'Product', sku: '1', offers: { price, availability: 'InStock' } })}</script>`;
    const two = block('10.00', 'application/ld+json') + block('50.00', '"application/ld+json"');
    expect(readLd(ldBlocks(two))).toMatchObject({ regularCents: 5000 });
    expect(ldBlocks(two, true)).toHaveLength(2);
    expect(`${read('../../../tools/stock-check/check.mjs')}${read('../../../tools/stock-check/gaming.mjs')}`.match(/ldBlocks\([^)]*, true\)/g)).toHaveLength(1);
  });
});

describe('Stone Age Gamer', () => {
  const stone = (...changes: Array<[string | RegExp, string]>) => say('stoneagegamer', at('stoneagegamer', ...changes));
  const no = 'not in stock 12999';
  it('has our colour’s stock, never another’s', () => {
    const prime = { ...pages[STONE]!, option: 'Prime' };
    expect(stoneAgeOptions(html.stoneagegamer).map((o) => o.label)).toEqual(expect.arrayContaining(['Prime', 'Crimson']));
    expect(say('stoneagegamer', html.stoneagegamer, prime)).toBe(no);
    expect(say('stoneagegamer', html.stoneagegamer, { ...prime, option: 'Gold' })).toBe('notfound');
    expect(say('stoneagegamer', html.stoneagegamer, { ...prime, option: undefined })).toBe('error');
    expect(stone(['data-product-attribute="swatch"', ''])).toBe('error');
    for (const list of ['in_stock_attributes', 'available_variant_values']) expect(stone([`"${list}":[10714,10715]`, `"${list}":[10715]`]), list).toBe(no);
    expect(stone(['"disabled_option_values":[]', '"disabled_option_values":["10714"]'])).toBe(no);
    expect(stone(['"available_variant_values":[10714,10715],', ''])).toBe('in stock 12999');
    expect(stone(['"in_stock_attributes":[10714,10715],', ''])).toBe('error');
    expect(stone(['value="10714" id', 'value="10714" disabled id'])).toBe(no);
    // Single quotes are quotes; a label it no longer gives, or gives with a price of its own, isn't one that is gone.
    expect(stone([/data-product-attribute-value="(\d+)"/, "data-product-attribute-value='10714'"])).toBe('error');
    expect(say('stoneagegamer', html.stoneagegamer.replaceAll(/data-product-attribute-value="(\d+)"/g, "data-product-attribute-value='$1'"))).toBe('in stock 12999');
    expect(stone([/data-product-attribute-value/, 'data-value'])).toBe('error');
    expect(stone(['title="Crimson"', 'title="Color: crimson"'])).toBe('error');
    expect(stone([/title="Crimson"([^>]*)><\/span>/, 'title="Crimson">+$20.00</span>'])).toBe('error');
    // A related item's stock first on the page.
    expect(say('stoneagegamer', `<script>const related={"in_stock_attributes":[10714],"instock":true,"purchasable":true}</script>${at('stoneagegamer', ['"in_stock_attributes":[10714,10715]', '"in_stock_attributes":[10715]'])}`)).toBe(no);
  });

  it('must be able to sell it, for one price in dollars', () => {
    expect(stone(['"instock":true', '"instock":false'])).toBe(no);
    expect(stone(['"purchasable":true', '"purchasable":false'])).toBe(no);
    expect(stone(['value="Add to Cart"', 'value="Pre-Order Now"'])).toBe(no);
    expect(stone(['"stock_message":null', '"stock_message":"Pre-order: ships in April"'])).toBe(no);
    expect(stone(['"stock_message":null', '"stock_message":"See below"'])).toBe('error');
    for (const [from, to] of [['"instock":true', '"inStock":true'], ['property="og:url"', 'property="og:address"'], ['id="form-action-addToCart"', 'id="new"'], ['"stock":null,', '']] as const) expect(stone([from, to]), to).toBe('error');
    expect(stone(['"currency":"USD"', '"currency":"CAD"'])).toBe('error');
    expect(stone(['amount" content="129.99"', 'amount" content="99.99"'])).toBe('error');
    // Four sizes at $7.99 to $15.99, and nothing chosen (its GameCube memory card).
    expect(stone(['"tax_label":"Tax"}', '"tax_label":"Tax","price_range":{"min":{},"max":{}}}'])).toBe('error');
    expect(stone(['"tax_label":"Tax"}', '"tax_label":"Tax","price_range":{"min":{},"max":{}}}'], ['"instock":true', '"instock":false'])).toBe('not in stock');
  });

  it('may offer an extra, as long as the page itself has chosen none', () => {
    const key = 'g-hyperkin-admiral-bluetooth-controller-for-nintendo-64-black';
    const page = read('gaming-pages/stoneagegamer-extra.html');
    expect(say('stoneagegamer', page, pages[key])).toBe('in stock 3999');
    expect(say('stoneagegamer', page.replace(' checked', ''), pages[key])).toBe('error');
    expect(say('stoneagegamer', page.replace('>NO<', '>SMALL<'), pages[key])).toBe('error');
  });
});

describe('Miniature Market', () => {
  const mini = (...changes: Array<[string | RegExp, string]>) => say('miniaturemarket', at('miniaturemarket', ...changes));
  it('counts the box to buy it in, and no related item', () => {
    expect(mini(['/InStock', '/OutOfStock'])).toBe('not in stock 1999');
    const related = '<meta itemprop="availability" content="https://schema.org/InStock"><button class="btn btn-buy" title="Add to cart">Add to cart</button>';
    expect(say('miniaturemarket', related + at('miniaturemarket', ['/InStock', '/OutOfStock']) + related)).toBe('not in stock 1999');
    expect(mini(['itemprop="availability"', 'itemprop="status"'])).toBe('error');
    expect(mini(['btn-buy', 'btn-notify'])).toBe('error');
    expect(mini([/Add to cart/, 'Preorder'])).toBe('not in stock 1999');
    expect(mini(['2023-08-23', '2050-01-29'])).toBe('not in stock 1999');
    expect(mini(['itemprop="sku"', ''])).toBe('error');
    expect(mini(['"USD"', '"CAD"'])).toBe('error');
    expect(mini([/\$19.99/, '$60.00'])).toBe('error');
    expect(mini(['class="price"', 'class="cost"'])).toBe('error');
    expect(mini(['content="https://www.miniaturemarket.com/number-drop-aeg7133.html"', 'content="https://www.miniaturemarket.com/other.html"'])).toBe('error');
    expect(mini([/amount"\s+content="19.99"/, 'amount" content="44.99"'])).toBe('error');
  });
});

describe('PowerA', () => {
  const power = (...changes: Array<[string | RegExp, string]>) => say('powera', at('powera', ...changes));
  const no = `not in stock ${PRICE.powera}`;
  it('needs every mark and button to say it can be bought now', () => {
    for (const [from, to] of [
      ['data-eol-status="False"', 'data-eol-status="True"'], ['data-is-available="True"', 'data-is-available="False"'], ['data-out-of-stock="False"', 'data-out-of-stock="True"'],
      ['data-instock="True"', 'data-instock="False"'], ['data-ispreorder="False"', 'data-ispreorder="True"'], ['add-to-cart-btn-block "', 'add-to-cart-btn-block hidden"'],
      ['coming-soon-btn-wrapper hidden', 'coming-soon-btn-wrapper'], ['out-of-stock hidden', 'out-of-stock'], ['id="AddToCart"', 'id="AddToCart" disabled'], ['id="AddToCart"', 'id="AddToCart" style="display:none"'],
      ['id="AddToCart"', 'id="AddToCart" hidden'], [/Add to Cart/, 'Pre-order'], ['data-hasbackorder="false"', 'data-hasbackorder="true"'],
      ['<button id="AddToCart"', '<fieldset disabled><button id="AddToCart"'],
    ] as Array<[string | RegExp, string]>) expect(power([from, to]), to).toBe(no);
    // What is missing, or new to us, isn't "sold out".
    for (const [from, to] of [
      ['id="AddToCart"', 'id="Other"'], ['id="OutOfStock"', 'id="Other"'], ['coming-soon-btn-wrapper', 'other'], ['data-instock="True"', ''], ['data-ispreorder="False"', ''], ['data-hasbackorder="false"', ''],
      ['data-is-available="True"', 'data-is-available="yes"'], [/Add to Cart/, 'Put in my bag'], [`data-gtm-variant-id="${pages[KEYS.powera]!.sku}"`, 'data-gtm-variant-id="X-02"'],
    ] as Array<[string | RegExp, string]>) expect(power([from, to]), to).toBe('error');
    // One in a comment or a script is no button.
    expect(power(['<button id="AddToCart"', '<!-- <button id="AddToCart"'], ['<button id="OutOfStock"', '--><button id="OutOfStock"'])).toBe('error');
    expect(power(['<button id="AddToCart"', '<script type="text/template"><button id="AddToCart">Add to Cart</button></script><button id="AddToCart"'])).toBe(`in stock ${PRICE.powera}`);
    expect(power(['id="AddToCart"', 'id="AddToCart" title="not hidden at all"'])).toBe(`in stock ${PRICE.powera}`);
  });

  it('sells what it has run out of as usual, with the day it comes back in a hidden note: not in stock', () => {
    const key = 'g-powera-advantage-wired-controller-for-xbox-series-x-s-arctic-ice';
    expect(pages[key]).toBeUndefined();
    const ours = { url: 'https://www.powera.com/p/arctic-ice/', sku: 'XBGP0519-01' };
    const page = read('gaming-pages/powera-backorder.html');
    expect(say('powera', page, ours)).toBe('not in stock 3799');
    expect(say('powera', page.replace(/<div class="backorder-alert[\s\S]*?<\/div>/, '').replace('data-hasbackorder="true"', 'data-hasbackorder="false"'), ours)).toBe('in stock 3799');
  });

  it('takes the price it sells for, and none that isn’t the lowest shown', () => {
    const price = (PRICE.powera / 100).toFixed(2);
    expect(power([`$${price}`, `$99.99</span><span class="sale">$${price}`])).toBe(`in stock ${PRICE.powera}`);
    expect(power([`$${price}`, `$${price}</span><span>Bundle $1.99`])).toBe('error');
    expect(power([`data-gtm-product-price="${price}"`, 'data-gtm-product-price="1.00"'])).toBe('error');
    expect(power(['data-gtm-product-price', 'data-x'], ['data-out-of-stock="False"', 'data-out-of-stock="True"'])).toBe('not in stock');
  });
});
