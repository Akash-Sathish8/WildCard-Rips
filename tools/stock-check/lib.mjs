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

const meta = (html, name) => new RegExp(`<meta[^>]*(?:property|itemprop)="${name}"[^>]*content="([^"]*)"`, 'i').exec(html)?.[1];

// Gaming only has prizes its stores have today (soldOutLeaves): whatever isn't plainly in stock, and ours, is not in stock.

/** Only the plain word: a back-order, a pre-order, "limited" or nothing at all isn't something we can buy today. */
const plainlyInStock = (availability) => /(^|\/)InStock$/i.test(String(availability ?? '').trim());

/** A page's own offer for exactly our product: by its SKU, or by its address where the store gives none (HYTE). */
export function readExact(blocks, { sku, url }) {
  const offers = ldOffers(blocks);
  const mine = offers.filter((o) => (sku ? String(o.sku ?? '') === sku : o.url === url));
  if (!mine.length) {
    // The page reads well, and names another: ours is gone. One that names nothing says nothing.
    const other = offers.map((o) => (sku ? o.sku : o.url)).find(Boolean);
    return other ? notFound(`the page is for ${other}, not ${sku ?? url}`) : failed(offers.length ? 'the page does not say what it is for' : 'no product data on the page');
  }
  if (new Set(mine.map((o) => `${o.price}|${o.availability}`)).size > 1) return failed('several offers for our product, and they differ');
  const cents = dollarsToCents(mine[0].price);
  return cents ? ok(cents, cents, plainlyInStock(mine[0].availability)) : failed(`price "${mine[0].price}" unreadable`);
}

/** Miniature Market: the product's own number, price and availability tags. */
export function readMiniatureMarket(html, sku) {
  const cents = dollarsToCents(meta(html, 'product:price:amount'));
  if (!cents) return failed('no price on the page');
  const shown = /itemprop="sku"[^>]*>\s*([^<]+?)\s*</.exec(html)?.[1];
  if (shown?.toUpperCase() !== sku.toUpperCase()) return shown ? notFound(`the page is for ${shown}, not ${sku}`) : failed('the page does not say what it is for');
  return ok(cents, cents, plainlyInStock(meta(html, 'availability')));
}

const buttonTag = (html, id) => new RegExp(`<button[^>]*\\bid="${id}"[^>]*>`).exec(html)?.[0];
/** By its class, or the plain attribute (not "aria-hidden", nor a word in another attribute's value). */
const isHidden = (tag) => /\sclass="[^"]*(?<![\w-])hidden(?![\w-])/.test(tag) || /\shidden(?=[\s=>/])/.test(tag.replace(/="[^"]*"/g, '=""'));

/**
 * PowerA: its page data says "in_stock": "false" for everything, so its buttons say it: "Add to Cart" shown and
 * working, "Out of Stock" hidden. The price box has the price before a sale too.
 */
export function readPowerA(html) {
  const box = /data-gtm-product-price="([\d.,]+)"[^>]*>([\s\S]{0,1500}?)<\/div>/.exec(html);
  const cents = dollarsToCents(box?.[1]);
  if (!cents) return failed('no price on the page');
  const shown = [...box[2].matchAll(/\$\s?([\d,]+\.\d\d)/g)].map((m) => dollarsToCents(m[1]));
  const [buy, soldOut] = [buttonTag(html, 'AddToCart'), buttonTag(html, 'OutOfStock')];
  return ok(Math.max(cents, ...shown), cents, !!buy && !isHidden(buy) && !/\sdisabled\b/.test(buy) && !!soldOut && isHidden(soldOut));
}

/**
 * Electronic Express: a page lists every colour, each under its own SKU id, the number in our address. Ours only, and only
 * one it ships: "shipStatusZone2" is its answer for a customer outside its own states, where a colour may be for pickup alone.
 * A page that also calls the product a pre-order contradicts itself: not in stock (every page read on 2026-12-31 said false).
 */
export function readElectronicExpress(html, id) {
  const from = html.indexOf(`"skuId":"${id}"`);
  if (!id || from < 0) return html.includes('"skuId":"') ? notFound(`no ${id} on its page any more`) : failed('no product data on the page');
  const next = html.indexOf('"skuId":"', from + 9);
  const ours = html.slice(from, next < 0 ? undefined : next);
  const m = /"skuDetails":\{"hasStock":(true|false)[^{}]*?"inventoryStatusLabel":"([^"]*)","price":\{[^{}]*?"effectivePrice":"\$([\d.,]+)","listPrice":\{"price":"\$([\d.,]+)"/.exec(ours);
  const cents = dollarsToCents(m?.[3]);
  if (!cents) return failed('no price on the page');
  const ships = /"shipStatusZone2":"([^"]*)"/.exec(ours)?.[1] ?? '';
  return ok(Math.max(dollarsToCents(m[4]) ?? cents, cents), cents, m[1] === 'true' && m[2] === 'In Stock' && /^In Stock\b.*\bReady to Ship$/.test(ships) && !ours.includes('"preOrderEnabled":true') && !/"preOrderable"\s*:\s*true/.test(html));
}

/**
 * Stone Age Gamer: the page's price, and whether it can be ordered. A page with colours or sizes says which
 * are in stock and which can be bought; ours is the one named by `option` (null: the page is for one thing only).
 * Never another one's stock.
 */
export function readStoneAge(html, option) {
  const cents = dollarsToCents(meta(html, 'product:price:amount'));
  const has = (k) => new RegExp(`"${k}"\\s*:\\s*(true|false)`).exec(html)?.[1] === 'true';
  if (!cents || !/"instock"\s*:\s*(true|false)/.test(html)) return failed('no product data on the page');
  const sells = has('instock') && has('purchasable');
  const options = stoneAgeOptions(html);
  if (!option) return options.length ? failed(`it comes in ${options.map((o) => o.label).join(', ')} and nothing says which is ours`) : ok(cents, cents, sells);
  const mine = options.filter((o) => o.label === option);
  if (!mine.length) return notFound(`no "${option}" on its page any more`);
  if (mine.length > 1) return failed(`"${option}" is on its page ${mine.length} times`);
  // Its ids may be numbers or text, spaced or not.
  const lists = (k) => new RegExp(`"${k}"\\s*:\\s*\\[([^\\]]*)\\]`).exec(html)?.[1].split(',').map((x) => x.replace(/[\s"]/g, '')).includes(mine[0].id);
  // Some pages leave out which can be bought: then the in-stock list and the page's own "purchasable" say it. One that leaves ours out means no.
  return ok(cents, cents, sells && lists('in_stock_attributes') === true && lists('available_variant_values') !== false && !lists('disabled_option_values'));
}
/** A page's choices: [{ id, label }]. */
export function stoneAgeOptions(html) {
  const seen = new Map();
  for (const m of html.matchAll(/data-product-attribute-value="(\d+)"[^>]*>([\s\S]{0,600}?)<\/(?:label|option)>/g)) {
    const label = /title="([^"]+)"/.exec(m[2])?.[1] ?? m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (label) seen.set(m[1], label);
  }
  return [...seen].map(([id, label]) => ({ id, label }));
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
      if (r.status !== 'ok' || !stores[p.retailer].trusted) {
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
