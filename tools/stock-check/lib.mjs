/**
 * The daily store check's pure parts (tools/stock-check/check.mjs runs them): what one store page
 * says about one product, and how a day's reads become the price feed `ops reprice --feed` takes.
 * Tested in apps/api/test/stock-check.test.ts.
 */

/** A read that worked. Prices are cents. `regularCents` is the store's list price,
 * `currentCents` what it sells for today (a sale). An item's value is one or the other (buildFeed), `inStock` whether it can be ordered for delivery
 * (null: the page didn't say). No prices at all: it is our product and can't be bought (Gaming's stores only). */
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

/** A page's product data. `unquoted`: also from tags whose type has no quotes, as Colamco writes them. */
export const ldBlocks = (html, unquoted = false) =>
  [...html.matchAll(unquoted ? /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/g : /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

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
 * at different regular prices are ours only where one is priced like ours (`knownCents`, as readTarget);
 * otherwise unreadable: the last good reading is carried instead.
 */
export function readNordstrom(blocks, html, knownCents) {
  const offers = [...html.matchAll(/"salability":\{"status":"(\w+)"[\s\S]{0,4000}?"isShipAvailable":(true|false)[\s\S]{0,4000}?"pricings":\[\{[\s\S]{0,300}?"sellingRetail":\{[^}]*?"price":"([\d.]+)"[^}]*\},"ownershipRetail":\{[^}]*?"price":"([\d.]+)"/g)].map((m) => ({
    ships: m[1] === 'SELLABLE' && m[2] === 'true',
    selling: dollarsToCents(m[3]),
    regular: dollarsToCents(m[4]),
  }));
  const [ld] = ldOffers(blocks);
  if (!offers.length) return ld ? readLd(blocks) : failed('no product data on the page');
  const shown = dollarsToCents(ld?.price);
  // Nothing says which colour is ours (a sold-out page): never take another colour's price.
  if (!ld && new Set(offers.map((o) => o.regular ?? o.selling)).size > 1) {
    const ours = knownCents ? offers.filter((o) => Math.abs((o.regular ?? o.selling) - knownCents) <= 100) : [];
    if (ours.length && new Set(ours.map((o) => o.regular ?? o.selling)).size === 1) return ok(ours[0].regular ?? ours[0].selling, ours[0].selling, ours.some((o) => o.ships));
    return failed('several colours at different prices and nothing says which is ours');
  }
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

/** A store we read fewer of than this (share) today is treated as unread: a blocked or changed site. */
export const MIN_READ_SHARE = 0.7;
/**
 * This run's reads -> feed rows, and what happened per store. Only what was read is in the feed, dated
 * when it was read: the API keeps the last price, stock and date of everything else.
 *
 * products: [{ key, retailer, valueCents, fixed?, salePriced? }]; reads: key -> read with `readAfter` (seconds after the claim).
 * A `fixed` product isn't read. A `salePriced` one (golf, LEGO) is worth what its store sells it for
 * today, sale included; any other its regular price. The regular price goes along: the API tells a sale
 * from a misread by it. Nothing is taken from a store read too little (`trusted`), but that an `onlyInStock` product (Gaming)
 * is sold out or gone: that is always sent, without a price where there is none to trust.
 */
export function buildFeed({ products, reads }) {
  const stores = {};
  for (const p of products) {
    const s = (stores[p.retailer] ??= { products: 0, fixed: 0, read: 0, soldOut: 0, notFound: 0, failed: 0, failures: [], trusted: true });
    s.products++;
    if (p.fixed) {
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
    s.trusted = asked > 0 && s.read / asked >= MIN_READ_SHARE;
  }
  const rows = products
    .filter((p) => !p.fixed && reads[p.key])
    .flatMap((p) => {
      const r = reads[p.key];
      const gone = r.status === 'notfound';
      if (r.status !== 'ok' || r.currentCents === null || !stores[p.retailer].trusted) {
        return p.onlyInStock && (gone || (r.status === 'ok' && r.inStock === false)) ? { key: p.key, inStock: false, ...(gone ? { gone } : {}), source: `store-check:${p.retailer}`, asOf: `+${r.readAfter}` } : [];
      }
      return {
        key: p.key,
        retailCents: p.salePriced ? Math.min(r.currentCents, r.regularCents) : r.regularCents,
        regularCents: r.regularCents,
        costCents: r.currentCents,
        inStock: r.inStock,
        source: `store-check:${p.retailer}`,
        asOf: `+${r.readAfter}`,
      };
    });
  return { rows, stores };
}

/** Each row names the claim it was read under: the API takes it under no other. */
export function feedCsv(rows, claim) {
  const cell = (v) => (v === null || v === undefined ? '' : String(v));
  return ['product_key,retail_cents,cost_cents,in_stock,source,as_of,regular_cents', ...rows.map((r) => [r.key, r.retailCents, r.costCents, r.gone ? 'gone' : r.inStock, r.source, `${claim}${r.asOf}`, r.regularCents].map(cell).join(','))].join('\n') + '\n';
}
