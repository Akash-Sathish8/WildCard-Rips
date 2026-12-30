/**
 * The daily store check's pure parts (tools/stock-check/check.mjs runs them): what one store page
 * says about one product, and how a day's reads become the price feed `ops reprice --feed` takes.
 * Tested in apps/api/test/stock-check.test.ts.
 */

/** A read that worked. Prices are cents. `regularCents` is the store's list price,
 * `currentCents` what it sells for today (a sale). An item's value is one or the other (buildFeed), `inStock` whether it can be ordered for delivery
 * (null: the page didn't say). */
export const ok = (regularCents, currentCents, inStock) => ({ status: 'ok', regularCents, currentCents: currentCents ?? regularCents, inStock });
/** The store has no page for it any more (a search that lands nowhere, a 404). */
export const notFound = (why) => ({ status: 'notfound', why });
/** Couldn't tell (blocked, timed out, a page we can't read). */
export const failed = (why) => ({ status: 'error', why });

export const dollarsToCents = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

/** schema.org availability -> can we order it now. A back-order can be (LEGO takes orders and ships
 * when it's back: a win waits a little); a pre-order or in-store-only item can't. Unknown words: null
 * (the page didn't say). */
export function schemaInStock(availability) {
  const word = String(availability ?? '').split('/').pop()?.toLowerCase() ?? '';
  if (['instock', 'limitedavailability', 'onlineonly', 'backorder'].includes(word)) return true;
  if (['outofstock', 'soldout', 'discontinued', 'preorder', 'presale', 'instoreonly'].includes(word)) return false;
  return null;
}

/** The Product offers in a page's JSON-LD blocks (texts of <script type="application/ld+json">). */
export function ldOffers(blocks) {
  const offers = [];
  for (const text of blocks) {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      continue;
    }
    const nodes = Array.isArray(json) ? json : Array.isArray(json?.['@graph']) ? json['@graph'] : [json];
    for (const node of nodes) {
      if (!node || !/Product/.test(String(node['@type']))) continue;
      const list = Array.isArray(node.offers) ? node.offers : node.offers?.offers ?? (node.offers ? [node.offers] : []);
      for (const o of Array.isArray(list) ? list : [list]) if (o && (o.price ?? o.lowPrice ?? o.lowprice) !== undefined) offers.push({ sku: node.sku, ...o });
    }
  }
  return offers;
}

/** One product page's JSON-LD -> a read (Ulta, LEGO, PGA TOUR Superstore). With `sku`, an offer
 * that names another sku (a shade we don't stock) is not ours: unreadable. */
export function readLd(blocks, sku) {
  const offers = ldOffers(blocks);
  const mine = sku ? offers.filter((o) => !o.sku || String(o.sku) === String(sku)) : offers;
  const offer = mine.find((o) => sku && String(o.sku) === String(sku)) ?? mine[0];
  if (!offer) return failed(offers.length ? `the page is for sku ${offers[0].sku}, not ${sku}` : 'no product data on the page');
  // A range (a driver's shafts): the lowest, the one a win would be.
  const cents = dollarsToCents(offer.price ?? offer.lowPrice ?? offer.lowprice);
  if (!cents) return failed(`price "${offer.price}" unreadable`);
  // LEGO names its regular price on a sale.
  const props = Array.isArray(offer.additionalProperty) ? offer.additionalProperty : [];
  const regular = dollarsToCents(props.find((p) => /regular price/i.test(String(p?.name)))?.value);
  return ok(regular && regular > cents ? regular : cents, cents, schemaInStock(offer.availability));
}

/** Apple: the exact part's own page (/shop/product/<part>). It names no stock, so a part Apple's page
 * sells counts as in stock, as every Apple product did before 2026-12-29. */
export function readApple(blocks, sku) {
  // Only an offer that names our part: a page for a whole family has a "from" price, not ours.
  const offers = ldOffers(blocks);
  // An iPhone's page prices it per carrier (financed, so lower) and unlocked: a win is bought unlocked.
  if (offers.some((o) => o.sku === `${sku}+unlocked`)) return readApple([JSON.stringify({ '@type': 'Product', offers: offers.filter((o) => o.sku === `${sku}+unlocked`).map((o) => ({ ...o, sku })) })], sku);
  if (offers.length && !offers.some((o) => String(o.sku) === String(sku))) return failed(`the page is for ${offers[0].sku ? `sku ${offers[0].sku}` : 'no one part'}, not ${sku}`);
  const r = readLd(blocks, sku);
  return r.status === 'ok' ? { ...r, inStock: r.inStock ?? true } : r;
}

// Ekster publishes one ProductGroup for every colour. Never substitute another variant.
export function readEkster(blocks, sku) {
  const [slug, id] = sku.split(':');
  if (!/^[a-z0-9-]+$/.test(slug) || !/^\d+$/.test(id)) return failed('invalid Ekster SKU');
  const url = `https://www.ekster.com/products/${slug}?variant=${id}`;
  for (const text of blocks) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      continue;
    }
    if (!Array.isArray(data?.hasVariant)) continue;
    const offer = data.hasVariant.find((v) => v?.offers?.url === url)?.offers;
    if (!offer) continue;
    const cents = dollarsToCents(offer.price);
    if (!cents || offer.priceCurrency !== 'USD') return failed('missing USD variant price');
    return ok(cents, cents, schemaInStock(offer.availability));
  }
  return failed('no matching Ekster variant');
}

/** Ulta: the JSON-LD has today's price; our sku's own entry in the page data has its list price. */
export function readUlta(blocks, html, sku) {
  const base = readLd(blocks, sku);
  if (base.status !== 'ok') return base;
  const list = dollarsToCents(new RegExp(`"${sku}"[^{}]{0,800}?"listPrice":"\\$([\\d.,]+)"`).exec(html)?.[1]);
  return list && list > base.currentCents ? ok(list, base.currentCents, base.inStock) : base;
}

/** PGA TOUR Superstore: the JSON-LD has today's price; on a sale the regular one is struck through
 * just after it ("strike-through list"). */
export function readPga(blocks, html) {
  const base = readLd(blocks);
  if (base.status !== 'ok') return base;
  const price = (base.currentCents / 100).toFixed(2).replace('.', '\\.');
  const struck = new RegExp(`<span class="value" content="${price}">(?:(?!class="value")[\\s\\S]){0,400}?class="strike-through list">\\s*<span class="value" content="([\\d.]+)"`).exec(html);
  const regular = dollarsToCents(struck?.[1]);
  return regular && regular > base.currentCents ? ok(regular, base.currentCents, base.inStock) : base;
}

/**
 * Nordstrom: each colour's offer in the page data (a sold-out item's page has no JSON-LD at all):
 * whether it ships, what it sells for ("sellingRetail") and Nordstrom's own regular price
 * ("ownershipRetail": a sale doesn't lower it, a clearance does, for good). The JSON-LD price, when
 * there is one, picks the colour on show; it's in stock when any colour ships. Without it, colours
 * at different regular prices are unreadable: the last good reading is carried instead.
 */
export function readNordstrom(blocks, html) {
  const offers = [...html.matchAll(/"salability":\{"status":"(\w+)"[\s\S]{0,4000}?"isShipAvailable":(true|false)[\s\S]{0,4000}?"pricings":\[\{[\s\S]{0,300}?"sellingRetail":\{[^}]*?"price":"([\d.]+)"[^}]*\},"ownershipRetail":\{[^}]*?"price":"([\d.]+)"/g)].map((m) => ({
    ships: m[1] === 'SELLABLE' && m[2] === 'true',
    selling: dollarsToCents(m[3]),
    regular: dollarsToCents(m[4]),
  }));
  const [ld] = ldOffers(blocks);
  if (!offers.length) return ld ? readLd(blocks) : failed('no product data on the page');
  const shown = dollarsToCents(ld?.price);
  // Nothing says which colour is ours (a sold-out page): never take another colour's price.
  if (!ld && new Set(offers.map((o) => o.regular ?? o.selling)).size > 1) return failed('several colours at different prices and nothing says which is ours');
  const pick = offers.find((o) => o.selling === shown) ?? offers[0];
  return ok(pick.regular ?? pick.selling, pick.selling, offers.some((o) => o.ships));
}

/** Sephora's page data (<script id="linkStore">): the chosen sku, by its id. */
export function readSephora(linkStore, skuId) {
  const product = linkStore?.page?.product;
  if (!product) return failed('no product data on the page');
  const skus = [product.currentSku, ...(product.regularChildSkus ?? []), ...(product.onSaleChildSkus ?? [])].filter(Boolean);
  const sku = skus.find((s) => String(s.skuId) === String(skuId));
  if (!sku) return notFound(`sku ${skuId} isn't on its product page`);
  const list = dollarsToCents(sku.listPrice);
  if (!list) return failed(`price "${sku.listPrice}" unreadable`);
  const sale = dollarsToCents(sku.salePrice);
  return ok(list, sale ?? list, sku.isOutOfStock === true ? false : sku.isOutOfStock === false ? true : null);
}

/**
 * Target's own product data (redsky pdp_client_v1). A product with versions (colours, sizes) can be
 * the parent: then it's in stock when any version ships, and a price range is narrowed to the
 * version whose list price is the one we had (`knownCents`), else it's unreadable.
 */
export function readTarget(json, tcin, knownCents) {
  const product = json?.data?.product;
  if (!product) return notFound('Target has no such item');
  const versions = flatVersions(product.variation_hierarchy ?? []);
  const self = versions.find((v) => String(v.tcin) === String(tcin));
  const ships = (v) => (v?.availability ?? v?.fulfillment)?.is_shipping_available;
  let inStock = null;
  if (self && typeof ships(self) === 'boolean') inStock = ships(self);
  else if (versions.length) inStock = versions.some((v) => ships(v) === true);

  const price = product.price ?? {};
  const regular = dollarsToCents(price.reg_retail ?? price.reg_retail_max);
  const regularMin = dollarsToCents(price.reg_retail_min ?? price.reg_retail ?? price.reg_retail_max);
  const current = dollarsToCents(price.current_retail ?? price.current_retail_min);
  const ranged = /\s-\s/.test(String(price.formatted_current_price ?? '')) || (regular && regularMin && regular !== regularMin);
  if (!ranged && (regular || current)) return ok(regular ?? current, current ?? regular, inStock);

  // A range: find the version priced like ours.
  for (const child of product.children ?? []) {
    const p = child.price ?? {};
    const reg = dollarsToCents(p.reg_retail ?? p.reg_retail_max ?? p.current_retail);
    if (reg && knownCents && Math.abs(reg - knownCents) <= 100) {
      const v = versions.find((x) => String(x.tcin) === String(child.tcin));
      return ok(reg, dollarsToCents(p.current_retail ?? p.current_retail_min) ?? reg, v && typeof ships(v) === 'boolean' ? ships(v) : inStock);
    }
  }
  return failed(`several versions (${price.formatted_current_price}) and none priced like ours`);
}

function flatVersions(list) {
  return list.flatMap((v) => [v, ...flatVersions(v.variation_hierarchy ?? [])]);
}

/** How many days old a reading may be and still stand in for one we couldn't take today. */
export const CARRY_DAYS = 3;
/** A store we read fewer of than this (share) today is treated as unread: a blocked or changed site. */
export const MIN_READ_SHARE = 0.7;
/** A store saying more than this share is sold out today is not believed for stock (a misread page). */
export const MAX_SOLD_OUT_SHARE = 0.4;
/** A sale is believed at any depth while the regular price is within this share of its last reading... */
const HOLD_SHARE = 0.5;
/** ...and the sale price is at least this share of it (a $3 driver is a misread). */
const SALE_FLOOR = 0.25;

/**
 * A day's reads -> feed rows, the next state, and what happened per store.
 *
 * A product with `salePriced: true` (golf, LEGO) is worth what its store sells it for today, sale
 * included; any other is worth the store's regular price. A big move of a sale-priced one is marked
 * `saleMove` when the store's regular price is still about what it was: a sale started or ended, so the
 * reprice applies it instead of holding the item out of its packs. A misread moves both, and is held.
 *
 * products: [{ key, retailer, valueCents }]; reads: key -> read; state: key -> { regularCents,
 * currentCents, inStock, readAt (ISO) } from earlier days. A product with `fixed: true`, or of a
 * retailer in `fixed`, isn't read at all: it keeps its value and counts as in stock. A `fixed: true`
 * one has its own source, "store-check:<store>-fixed": dated today every day, it would hide from the
 * API's alert that the rest of its store can't be read.
 *
 * A product we couldn't read today keeps its last reading for CARRY_DAYS, then leaves the feed (the
 * reprice takes it out of its packs as unpriced until it's read again), unless its whole store went
 * unread: then every reading stays. A product never read starts from its catalog value, counted from today.
 */
export function buildFeed({ products, reads, state, today, fixed = [] }) {
  const now = new Date(today);
  const isFixed = (p) => p.fixed === true || fixed.includes(p.retailer);
  const worth = (p, e) => (p.salePriced ? Math.min(e.currentCents, e.regularCents) : e.regularCents);
  const isSaleMove = (p, before, e) =>
    !!p.salePriced && !!before && Math.abs(e.regularCents - before.regularCents) <= before.regularCents * HOLD_SHARE && e.currentCents >= e.regularCents * SALE_FLOOR;
  const stores = {};
  for (const p of products) {
    const s = (stores[p.retailer] ??= { products: 0, fixed: 0, read: 0, soldOut: 0, notFound: 0, failed: 0, failures: [], trusted: true, stockTrusted: true });
    s.products++;
    if (isFixed(p)) {
      s.fixed++;
      continue;
    }
    const r = reads[p.key];
    if (r?.status === 'ok') {
      s.read++;
      if (r.inStock === false) s.soldOut++;
    } else if (r?.status === 'notfound') s.notFound++;
    else if (r) {
      s.failed++;
      if (s.failures.length < 3) s.failures.push(`${p.key}: ${r.why}`);
    }
  }
  for (const s of Object.values(stores)) {
    const asked = s.products - s.fixed;
    if (!asked) continue;
    s.trusted = s.read / asked >= MIN_READ_SHARE;
    s.stockTrusted = s.trusted && s.soldOut / Math.max(1, s.read) <= MAX_SOLD_OUT_SHARE;
  }

  const rows = [];
  const next = { ...state };
  const changes = { soldOut: [], back: [], prices: [], dropped: [], carried: 0 };
  for (const p of products) {
    const before = state[p.key];
    const r = reads[p.key];
    const s = stores[p.retailer];
    let entry = null;
    if (isFixed(p)) {
      entry = { regularCents: before?.regularCents ?? p.valueCents, currentCents: before?.currentCents ?? p.valueCents, inStock: true, readAt: now.toISOString() };
    } else if (r?.status === 'ok' && s.trusted) {
      entry = { regularCents: r.regularCents, currentCents: r.currentCents, inStock: s.stockTrusted ? r.inStock : (before?.inStock ?? null), readAt: now.toISOString() };
      // A new price can carry older stock. Keep the price date for CARRY_DAYS.
      if (!s.stockTrusted && before) entry.stockReadAt = before.stockReadAt ?? before.readAt;
      if (entry.inStock === false && before?.inStock !== false) changes.soldOut.push(p.key);
      if (entry.inStock === true && before?.inStock === false) changes.back.push(p.key);
      const was = before ? worth(p, before) : p.valueCents;
      if (Math.abs(worth(p, entry) - was) >= 100) changes.prices.push({ key: p.key, from: was, to: worth(p, entry) });
    } else {
      // A product its store didn't give us today, while the store gave us the rest: after CARRY_DAYS
      // it leaves the feed. A whole store we couldn't read (blocked, changed) keeps every reading,
      // however old: emptying a category is worse than old prices, and the API's store_check_stale
      // alert names a store whose readings get old.
      const since = before?.readAt ? new Date(before.readAt) : null;
      const fresh = !s.trusted || (since ? (now - since) / 86_400_000 <= CARRY_DAYS : true);
      if (!fresh) {
        changes.dropped.push(p.key);
        continue;
      }
      changes.carried++;
      entry = before ?? { regularCents: p.valueCents, currentCents: p.valueCents, inStock: null, readAt: now.toISOString() };
    }
    next[p.key] = entry;
    // The API uses as_of to decide when stock needs manual verification.
    rows.push({ key: p.key, retailCents: worth(p, entry), costCents: entry.currentCents, inStock: entry.inStock, source: `store-check:${p.retailer}${p.fixed && !fixed.includes(p.retailer) ? '-fixed' : ''}`, asOf: (entry.stockReadAt ?? entry.readAt).slice(0, 10), ...(isSaleMove(p, before, entry) ? { saleMove: true } : {}) });
  }
  return { rows, state: next, stores, changes };
}

export function feedCsv(rows) {
  const cell = (v) => (v === null || v === undefined ? '' : String(v));
  return ['product_key,retail_cents,cost_cents,in_stock,source,as_of,sale_move', ...rows.map((r) => [r.key, r.retailCents, r.costCents, cell(r.inStock), r.source, r.asOf, r.saleMove ? 'true' : ''].map(cell).join(','))].join('\n') + '\n';
}
