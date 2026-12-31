/**
 * How the store check reads Gaming's stores (docs/stock-check.md, "Gaming"). A prize there is only in the packs while its store
 * plainly has it, so these say "in stock" for one thing alone: our product, new, sold by the store itself for one price in US
 * dollars, with a working "Add to Cart". Three other answers:
 *
 * - it is our product, but it can't be bought like that: not in stock (its price too, if the page has one);
 * - the page is for another product: gone;
 * - we can't tell (a page that contradicts itself, a price range, a layout we don't know, maintenance): unreadable, and the last
 *   reading counts until it is 36 hours old.
 *
 * Every reader was written from its store's real pages of 2026-12-31 (apps/api/test/gaming-pages/), and is only as good as those.
 */
import { dollarsToCents, failed, ldBlocks, notFound, ok } from './lib.mjs';

/** Ours, and not for sale the ordinary way. */
const notSold = (why) => ({ status: 'ok', regularCents: null, currentCents: null, inStock: false, why });
/** Where a store says how many it has, fewer than this is not in stock: the last few can be gone before we order one. */
const ENOUGH = 5;
/** What it sells for today is its value: a "retail price" beside it counts for nothing. */
const priced = (cents, inStock) => ok(cents, cents, inStock);

// ---- The page's own tags ----------------------------------------------------------------------
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name.toLowerCase()] ?? all));
const words = (s) => decode(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
/** What a visitor gets: no comments, scripts or templates. */
const markup = (html) => html.replace(/<!--[\s\S]*?-->|<(script|template|noscript|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');

function attributes(tag) {
  const all = {};
  for (const m of tag.replace(/^<\/?[\w-]+/, '').matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/g)) all[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4] ?? '');
  return all;
}
/** Every opening tag that fits. */
function tags(html, fits) {
  const found = [];
  for (const m of html.matchAll(/<([a-z][\w-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const tag = { name: m[1].toLowerCase(), at: m.index, end: m.index + m[0].length, a: attributes(m[0]) };
    if (fits(tag.a, tag.name)) found.push(tag);
  }
  return found;
}
/** The one that fits: none, or several, is not something to guess about. */
const only = (html, fits) => {
  const found = tags(html, fits);
  return found.length === 1 ? found[0] : undefined;
};
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
/** A tag's own part of the page, to where it closes. */
function part(html, tag) {
  let depth = 1;
  const same = new RegExp(`<(/?)${tag.name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, 'gi');
  same.lastIndex = tag.end;
  for (let m; (m = same.exec(html)); ) if ((depth += m[1] ? -1 : 1) === 0) return html.slice(tag.at, m.index + m[0].length);
  return html.slice(tag.at);
}
const classes = (a) => (a.class ?? '').split(/\s+/);
const has = (name) => (a) => classes(a).includes(name);
const hides = (a) => classes(a).some((c) => ['hidden', 'd-none', 'visually-hidden'].includes(c)) || 'hidden' in a || a['aria-hidden'] === 'true' || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style ?? '');
/** Shown to a visitor: neither it nor anything around it is hidden. */
function shown(html, tag) {
  if (hides(tag.a)) return false;
  const around = [];
  for (const m of html.slice(0, tag.at).matchAll(/<(\/?)([a-z][\w-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const name = m[2].toLowerCase();
    if (VOID.has(name)) continue;
    if (!m[1]) around.push({ name, hidden: hides(attributes(m[0])) });
    else {
      const open = around.map((x) => x.name).lastIndexOf(name);
      if (open >= 0) around.length = open;
    }
  }
  return !around.some((x) => x.hidden);
}
/** A button a visitor can press, that says exactly this. */
const works = (html, tag, says) => !!tag && !('disabled' in tag.a) && tag.a['aria-disabled'] !== 'true' && shown(html, tag) && says.test(tag.name === 'input' ? (tag.a.value ?? '') : words(part(html, tag)) || (tag.a.title ?? ''));
const ADD_TO_CART = /^add to cart$/i;

const metaOf = (html, name) => only(html, (a, tag) => tag === 'meta' && (a.property === name || a.itemprop === name))?.a.content;
const plainlyInStock = (word) => /^(?:https?:\/\/schema\.org\/)?InStock$/.test(String(word ?? '').trim());

// ---- Addresses --------------------------------------------------------------------------------
/** The same page: store, path, and whatever our address picks (a colour). It may say more. */
export function sameAddress(theirs, ours) {
  try {
    const [a, b] = [new URL(theirs), new URL(ours)];
    const host = (u) => u.hostname.replace(/^www\./, '');
    const path = (u) => decodeURIComponent(u.pathname).replace(/\/$/, '').toLowerCase();
    return a.protocol === 'https:' && host(a) === host(b) && path(a) === path(b) && [...b.searchParams].every(([k, v]) => a.searchParams.get(k) === v);
  } catch {
    return false;
  }
}

const HUMAN_CHECK = /just a moment|access denied|are you a (human|robot)|verify (that )?you are|attention required|pardon our interruption|security check|checking your browser/i;
const HUMAN_CHECK_AT = /siteclosed|captcha|challenge|blocked|access-denied|perimeterx/i;
const CLOSED = /maintenance|be (right )?back|temporarily|unavailable|\berror\b|\bsorry\b|try again|waiting room|\bqueue\b|sign ?in|log ?in|password/i;
const titleOf = (html) => words(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');

/** The store wants to know whether we're a person: we leave (check.mjs). */
export function asksForHuman({ url, text }, asked) {
  return (HUMAN_CHECK_AT.test(url) && !HUMAN_CHECK_AT.test(asked)) || HUMAN_CHECK.test(titleOf(text)) || /_cf_chl_opt|px-captcha|id="challenge-form"/.test(text);
}

/** Sent on to another page. Only an ordinary page of the same store means ours is gone; "back soon", a sign-in or another site doesn't. */
export function ledElsewhere({ url, text }, asked, store) {
  const why = `its page now leads to ${String(url).slice(0, 100)}`;
  let host;
  try {
    const u = new URL(url);
    host = u.protocol === 'https:' ? u.hostname.replace(/^www\./, '') : '';
    if (CLOSED.test(u.pathname.replace(/[-_/]/g, ' '))) return failed(why);
  } catch {
    return failed(why);
  }
  if (host !== new URL(asked).hostname.replace(/^www\./, '') || CLOSED.test(titleOf(text)) || !ORDINARY[store].test(text)) return failed(why);
  return notFound(why);
}
/** On every ordinary page of the store, and on nothing it shows while it is closed. */
const ORDINARY = {
  stoneagegamer: /<meta property="og:site_name" content="Stone Age Gamer"/,
  miniaturemarket: /<meta property="og:site_name" content="Miniature Market"/,
  powera: /<meta property="og:site_name" content="PowerA"/,
  centralcomputer: /<meta property="og:site_name" content="Central Computers"/,
  colamco: /<meta property=og:site_name content=COLAMCO>/,
  steelseries: /\\"nextjs-regions\\"/,
  videogamesnewyork: /<meta property="og:site_name" content="Videogamesnewyork"/,
  retrofighters: /<meta property="og:site_name" content="Retro Fighters"/,
};

// ---- Stores whose product data says it (JSON-LD) ------------------------------------------------
/** What an offer may say without changing what we'd pay or get. Anything else we don't know: unreadable until somebody looks. */
const HARMLESS = new Set(['@id', '@type', 'availability', 'checkoutPageURLTemplate', 'description', 'gtin', 'gtin12', 'gtin13', 'hasMerchantReturnPolicy', 'image', 'itemCondition', 'mpn', 'name', 'price', 'priceCurrency', 'priceSpecification', 'priceValidUntil', 'seller', 'shippingDetails', 'sku', 'url', 'warranty']);
const HARMLESS_PRICE = new Set(['@type', 'price', 'priceCurrency', 'priceType', 'validThrough', 'validFrom', 'valueAddedTaxIncluded']);
const listOf = (x) => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);

/**
 * The page's one product and its one offer. `condition`: this store always says it is new; the others say nothing (all they sell
 * is new). `seller`: the name it gives itself.
 */
function readOffer(blocks, { sku, url }, { condition = false, seller } = {}) {
  const found = [];
  for (const text of blocks) {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      continue;
    }
    for (const node of Array.isArray(json) ? json : Array.isArray(json?.['@graph']) ? json['@graph'] : [json]) if (listOf(node?.['@type']).some((t) => /Product/.test(String(t)))) found.push(node);
  }
  if (!found.length) return failed('no product data on the page');
  // One of several may be a related item: the page's own must be the only one.
  if (found.length > 1) return failed(`${found.length} products in the page's data`);
  const [product] = found;
  if (!product.sku) return failed('the page does not say what it is for');
  if (String(product.sku) !== sku) return notFound(`the page is for ${String(product.sku).slice(0, 60)}, not ${sku}`);

  const ordinary = [];
  for (const o of listOf(product.offers)) {
    if (!/(^|\/)Offer$/.test(String(o?.['@type']))) return failed(`the offer is a ${String(o?.['@type']).slice(0, 40)}`);
    if (o.sku !== undefined && String(o.sku) !== sku) return failed(`its offer is for ${String(o.sku).slice(0, 60)}`);
    if (o.itemCondition === undefined ? condition : !/(^|\/)NewCondition$/.test(String(o.itemCondition))) continue;
    if (o.seller !== undefined && (!seller || o.seller?.name !== seller)) continue;
    if (o.availableDeliveryMethod !== undefined || o.validForMemberTier !== undefined || o.eligibleCustomerType !== undefined || o.businessFunction !== undefined) continue;
    const prices = listOf(o.priceSpecification);
    if (prices.some((s) => ['billingDuration', 'billingIncrement', 'billingStart', 'referenceQuantity', 'eligibleQuantity', 'membershipPointsEarned', 'validForMemberTier'].some((k) => s?.[k] !== undefined))) continue;
    const odd = Object.keys(o).find((k) => !HARMLESS.has(k)) ?? prices.flatMap((s) => Object.keys(s ?? {})).find((k) => !HARMLESS_PRICE.has(k));
    if (odd) return failed(`its offer says "${odd.slice(0, 40)}", which we don't know`);
    ordinary.push(o);
  }
  if (!ordinary.length) return notSold('no ordinary offer from the store itself');
  if (ordinary.every((o) => o.availability !== undefined && !plainlyInStock(o.availability)) && ordinary.some((o) => o.price === undefined)) return notSold('sold out');
  if (ordinary.length > 1) return failed(`${ordinary.length} offers for our product`);
  const [o] = ordinary;
  if (!sameAddress(o.url, url)) return failed(`its offer is for another page (${String(o.url).slice(0, 100)})`);
  if (o.priceCurrency !== 'USD' || listOf(o.priceSpecification).some((s) => s.priceCurrency !== 'USD')) return failed(`its price is in ${String(o.priceCurrency).slice(0, 10)}`);
  const cents = dollarsToCents(o.price);
  if (!cents) return failed(`price "${String(o.price).slice(0, 20)}" unreadable`);
  // Beside its price a store may give a "list" price. Any other price that differs contradicts it.
  if (listOf(o.priceSpecification).some((s) => dollarsToCents(s.price) !== cents && !/(^|\/)(ListPrice|StrikethroughPrice)$/.test(String(s.priceType)))) return failed('its offer gives several prices');
  return priced(cents, plainlyInStock(o.availability));
}
/** The offer, and then what else the page must say before it counts as in stock. */
function confirmed(read, check) {
  if (read.status !== 'ok' || read.currentCents === null || !read.inStock) return read;
  return check(read.currentCents) ?? read;
}
const CONFLICT = failed("the page's own prices differ");

/** The box to buy it in says "IN STOCK", "LIMITED STOCK" or neither; the product data says InStock for the first two. */
export function readColamco(html, ours) {
  return confirmed(readOffer(ldBlocks(html, true), ours, { condition: true }), (cents) => {
    const page = markup(html);
    const box = only(page, has('product-buybox'));
    if (!box) return failed('no box to buy it in');
    const inside = part(page, box);
    const now = tags(inside, has('product-price-current')).map((t) => dollarsToCents(words(part(inside, t))));
    if (now.length !== 1 || now[0] !== cents) return CONFLICT;
    const chips = tags(inside, has('product-stock-chip'));
    return chips.length === 1 && classes(chips[0].a).includes('in_stock') && words(part(inside, chips[0])) === 'IN STOCK' ? undefined : priced(cents, false);
  });
}

export function readCentralComputer(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours), (cents) => {
    const page = markup(html);
    if (dollarsToCents(metaOf(page, 'product:price:amount')) !== cents || metaOf(page, 'product:price:currency') !== 'USD') return CONFLICT;
    const form = only(page, (a, tag) => tag === 'form' && a['data-product-sku'] === ours.sku);
    const button = form && only(page, (a) => a.id === 'product-addtocart-button');
    return metaOf(page, 'product:availability') === 'in stock' && works(page, button, ADD_TO_CART) ? undefined : priced(cents, false);
  });
}

/** Its page data has each product's price too, and they have disagreed (Rival 3 Wireless Gen 2 Lavender, 2026-12-31). */
export function readSteelSeries(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours), (cents) => {
    const own = [...html.matchAll(/\\?"c_discountedProductPrice\\?"\s*:\s*([\d.]+)/g)].map((m) => dollarsToCents(m[1]));
    return own.length && own.every((c) => c === cents) ? undefined : CONFLICT;
  });
}

/** Each colour is a page of its own here, by its address. The form has every colour's stock. */
export function readRetroFighters(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours, { seller: 'Retro Fighters' }), (cents) => {
    const page = markup(html);
    const button = tags(page, has('single_add_to_cart_button'));
    if (button.length !== 1) return failed(`${button.length} buttons to buy it`);
    if (!works(page, button[0], ADD_TO_CART)) return priced(cents, false);
    const form = only(page, has('variations_form'));
    if (!form) return undefined;
    let colours;
    try {
      colours = JSON.parse(form.a['data-product_variations']);
    } catch {
      return failed('its colours are unreadable');
    }
    const mine = Array.isArray(colours) ? colours.filter((c) => c.sku === ours.sku) : [];
    if (mine.length !== 1) return failed(`our colour is in its form ${mine.length} times`);
    if (dollarsToCents(mine[0].display_price) !== cents) return CONFLICT;
    return mine[0].is_in_stock === true && mine[0].is_purchasable === true && mine[0].variation_is_active === true && mine[0].backorders_allowed === false && (typeof mine[0].max_qty !== 'number' || mine[0].max_qty >= ENOUGH) ? undefined : priced(cents, false);
  });
}

// ---- BigCommerce stores: what the page itself was made from ("BCData") ---------------------------
function shopData(html) {
  const all = [...html.matchAll(/var BCData = (\{.*\});?\s*$/gm)];
  if (all.length !== 1) return undefined;
  try {
    return JSON.parse(all[0][1]).product_attributes;
  } catch {
    return undefined;
  }
}
/** Its price in cents, or why there is none to take. */
function shopPrice(data) {
  const now = data.price?.without_tax;
  if (data.price?.price_range) return failed('a range of prices, and nothing says which is ours');
  if (now?.currency !== 'USD') return failed(`its price is in ${String(now?.currency).slice(0, 10)}`);
  return dollarsToCents(now.value) ?? failed('no price on the page');
}
const cartButton = (page) => only(page, (a) => a.id === 'form-action-addToCart');

export function readVideogamesNewYork(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours, { condition: true }), (cents) => {
    const data = shopData(html);
    if (!data || typeof data.instock !== 'boolean') return failed('no product data on the page');
    const price = shopPrice(data);
    if (typeof price !== 'number') return price;
    if (price !== cents) return CONFLICT;
    const page = markup(html);
    return data.instock && data.purchasable === true && data.available_on_hand >= ENOUGH && works(page, cartButton(page), ADD_TO_CART) ? undefined : priced(cents, false);
  });
}

/**
 * Stone Age Gamer. `id`: its number for the product, which stays when the name or address changes. A page with colours or sizes
 * says which are in stock and which can be bought; ours is the one named by `option` (none: the page is for one thing only).
 */
export function readStoneAge(html, { url, id, option }) {
  const page = markup(html);
  const data = shopData(html);
  const own = tags(page, (a, tag) => tag === 'input' && a.name === 'product_id').map((t) => t.a.value);
  if (!data || typeof data.instock !== 'boolean' || new Set(own).size !== 1) return failed('no product data on the page');
  if (own[0] !== id || !sameAddress(metaOf(page, 'og:url'), url)) return notFound(`the page is for product ${own[0].slice(0, 20)}, not ${id}`);

  const groups = tags(page, (a) => 'data-product-attribute' in a).map((g) => part(page, g));
  let mine;
  let rest = groups;
  if (option) {
    const named = groups.flatMap((g) => stoneAgeOptions(g).filter((o) => o.label === option).map((o) => ({ ...o, g })));
    if (!groups.length) return failed('its choices are not on the page');
    if (!named.length) return notFound(`no "${option}" on its page any more`);
    if (named.length > 1) return failed(`"${option}" is on its page ${named.length} times`);
    mine = named[0].id;
    rest = groups.filter((g) => g !== named[0].g);
  }
  // An extra to add ("Add Dongle Support Brace") is nothing to us while the page has chosen "no" itself.
  if (!rest.every(declined)) return failed(`it comes in ${rest.flatMap(stoneAgeOptions).map((o) => o.label).join(', ').slice(0, 100) || 'several kinds'} and nothing says which is ours`);

  const listed = (k) => (Array.isArray(data[k]) ? data[k].map(String).includes(mine) : undefined);
  // Pages that leave out which can be bought: the in-stock list and the page's own "purchasable" say it.
  const sells = data.instock && data.purchasable === true && (!option || (listed('in_stock_attributes') === true && listed('available_variant_values') !== false && listed('disabled_option_values') !== true));
  const cents = shopPrice(data);
  if (typeof cents !== 'number') return sells ? cents : notSold('sold out');
  const heading = only(page, (a) => a.itemprop === 'offers' && has('price-section--withoutTax')(a));
  if (!heading || dollarsToCents(metaOf(part(page, heading), 'price')) !== cents || dollarsToCents(metaOf(page, 'product:price:amount')) !== cents) return CONFLICT;
  return priced(cents, sells && works(page, cartButton(page), ADD_TO_CART));
}
function declined(group) {
  const chosen = tags(group, (a, tag) => (tag === 'input' && 'checked' in a) || (tag === 'option' && 'selected' in a));
  return chosen.length === 1 && stoneAgeOptions(group).some((o) => o.id === chosen[0].a.value && /^no(ne)?$/i.test(o.label));
}
/** A page's choices: [{ id, label }]. */
export function stoneAgeOptions(html) {
  const seen = new Map();
  for (const m of html.matchAll(/data-product-attribute-value="(\d+)"[^>]*>([\s\S]{0,600}?)<\/(?:label|option)>/g)) {
    const label = decode(/title="([^"]+)"/.exec(m[2])?.[1] ?? words(m[2]));
    if (label) seen.set(m[1], label);
  }
  return [...seen].map(([id, label]) => ({ id, label }));
}

// ---- Miniature Market and PowerA: the box to buy it in ---------------------------------------------
export function readMiniatureMarket(html, { url, sku }) {
  const page = markup(html);
  const block = only(page, (a) => a.id === 'product-detail-buy-block');
  const own = block && part(page, block);
  const number = own && only(own, (a) => a.itemprop === 'sku');
  const shownSku = number && words(part(own, number));
  if (!shownSku) return failed('the page does not say what it is for');
  if (shownSku.toUpperCase() !== sku.toUpperCase()) return notFound(`the page is for ${shownSku.slice(0, 60)}, not ${sku}`);
  const offer = only(own, (a) => a.itemprop === 'offers');
  if (!offer || !/\/Offer$/.test(offer.a.itemtype ?? '')) return failed('no one offer on the page');
  const its = part(own, offer);
  const at = only(its, (a) => a.itemprop === 'url')?.a.content;
  if (!sameAddress(at, url)) return failed(`its offer is for another page (${String(at).slice(0, 100)})`);
  const cents = dollarsToCents(metaOf(its, 'price'));
  const buys = tags(own, has('btn-buy'));
  // "Add to cart" also takes pre-orders here: a day still to come says it is one.
  const out = metaOf(own, 'releaseDate');
  const sells = plainlyInStock(metaOf(its, 'availability')) && buys.length === 1 && works(own, buys[0], ADD_TO_CART) && !(Date.parse(out) > Date.now());
  if (!cents) return sells ? failed('no price on the page') : notSold('sold out');
  if (metaOf(its, 'priceCurrency') !== 'USD' || metaOf(page, 'product:price:currency') !== 'USD') return failed('its price is not in US dollars');
  if (dollarsToCents(metaOf(page, 'product:price:amount')) !== cents) return CONFLICT;
  return priced(cents, sells);
}

/**
 * PowerA: its data says "in_stock": "false" for everything, so the box's own marks and buttons say it. It takes orders for what it has
 * run out of, with "Add to Cart" and every mark as usual: only a hidden note says "backordered, expected in stock 03/09/2027".
 */
export function readPowerA(html, { sku }) {
  const page = markup(html);
  const main = only(page, has('Product-info-wrapper'));
  const own = main?.a['data-gtm-product-id'];
  if (!own) return failed('the page does not say what it is for');
  if (own !== sku) return notFound(`the page is for ${own.slice(0, 60)}, not ${sku}`);
  const box = part(page, main);
  const one = (fits) => only(box, fits);
  const cart = one((a) => a.id === 'add-to-cart-btn-block');
  const soldOut = one((a) => a.id === 'OutOfStock');
  const soon = one(has('coming-soon-btn-wrapper'));
  const later = tags(box, (a) => classes(a).includes('backorder-alert') || (a['data-hasbackorder'] ?? 'false').toLowerCase() !== 'false').length > 0;
  const sells =
    !later && main.a['data-eol-status'] === 'False' && main.a['data-is-available'] === 'True' && main.a['data-out-of-stock'] === 'False' &&
    cart?.a['data-instock'] === 'True' && cart.a['data-ispreorder'] === 'False' &&
    works(box, one((a) => a.id === 'AddToCart'), ADD_TO_CART) && !!soldOut && !shown(box, soldOut) && !!soon && !shown(box, soon);
  const price = one((a) => 'data-gtm-product-price' in a);
  const cents = dollarsToCents(price?.a['data-gtm-product-price']);
  if (!cents) return sells ? failed('no price on the page') : notSold('sold out');
  // The box shows it, alone or beside a higher one it used to be.
  const seen = [...words(part(box, price)).matchAll(/\$\s?([\d,]+\.\d\d)/g)].map((m) => dollarsToCents(m[1]));
  return seen.length && Math.min(...seen) === cents ? priced(cents, sells) : CONFLICT;
}

/** Which reader reads which store. Each gets the page and its line in gaming-pages.json. */
export const GAMING_READERS = {
  stoneagegamer: readStoneAge,
  miniaturemarket: readMiniatureMarket,
  powera: readPowerA,
  centralcomputer: readCentralComputer,
  colamco: readColamco,
  steelseries: readSteelSeries,
  videogamesnewyork: readVideogamesNewYork,
  retrofighters: readRetroFighters,
};
/** What the store answered for a product (HTTP 200) -> a read. */
export function readGaming(store, answer, ours) {
  return sameAddress(answer.url, ours.url) ? GAMING_READERS[store](answer.text, ours) : ledElsewhere(answer, ours.url, store);
}
