/**
 * How the store check reads Gaming's stores (docs/stock-check.md, "Gaming"). A prize there is only in the packs while its store
 * plainly has it, so these say "in stock" for one thing alone: our product, new, sold by the store itself for one price in US
 * dollars, with a working "Add to Cart". Three other answers:
 *
 * - it is our product, and the page says in so many words that it can't be bought like that: not in stock (its price too, if the
 *   page has one);
 * - the page says it is for another product: gone;
 * - we can't tell (something we look for is missing or says what we don't know, a page that contradicts itself, a price range,
 *   maintenance): unreadable, and the last reading counts until it is 36 hours old.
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

/**
 * Every mark a page must carry: true (as when it can be bought), false (it says it can't), undefined (it isn't there, or says what
 * we don't know). One that says no is enough for "not in stock"; without one, all must say yes.
 */
function judge(cents, marks) {
  const is = (value) => Object.keys(marks).find((name) => marks[name] === value);
  const no = is(false);
  if (no) return typeof cents === 'number' ? { ...priced(cents, false), why: `not as when it can be bought: ${no}` } : notSold(`not as when it can be bought: ${no}`);
  const missing = is(undefined);
  if (missing) return failed(`the page doesn't say it as we know it: ${missing}`);
  return typeof cents === 'number' ? priced(cents, true) : (cents ?? failed('no price on the page'));
}
/** A word of the page's that is one of two. */
const either = (word, yes, no) => (word === yes ? true : word === no ? false : undefined);
/** A number of the page's ("1,356" too). `null`, or nothing in it: the store keeps no count, and says no more. */
const plenty = (count) => {
  if (count === null || count === '') return true;
  const n = typeof count === 'string' && /^\d[\d,]*$/.test(count.trim()) ? Number(count.replaceAll(',', '')) : count;
  return typeof n === 'number' && Number.isFinite(n) ? n >= ENOUGH : undefined;
};
/** The same where the store always gives a number. */
const counted = (count) => (count === null || count === '' ? undefined : plenty(count));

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
/** What is around a tag. */
function around(html, tag) {
  const open = [];
  for (const m of html.slice(0, tag.at).matchAll(/<(\/?)([a-z][\w-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const name = m[2].toLowerCase();
    if (VOID.has(name)) continue;
    if (!m[1]) open.push({ name, a: attributes(m[0]) });
    else {
      const last = open.map((x) => x.name).lastIndexOf(name);
      if (last >= 0) open.length = last;
    }
  }
  return open;
}
/** Shown to a visitor: neither it nor anything around it is hidden. */
const shown = (html, tag) => !hides(tag.a) && !around(html, tag).some((x) => hides(x.a));
/** What a button says when it can't be bought now. */
const NOT_NOW = /out of stock|sold out|pre-?\s?order|back-?\s?order|notify|coming soon|unavailable|not available|wait\s?list|discontinued|special order|in-?\s?store only/i;
/** A mark (judge): a button a visitor can press, that says exactly this. */
function pressed(html, tag, says) {
  if (!tag) return undefined;
  const text = tag.name === 'input' ? (tag.a.value ?? '') : words(part(html, tag)) || (tag.a.title ?? '');
  if ('disabled' in tag.a || tag.a['aria-disabled'] === 'true' || !shown(html, tag) || around(html, tag).some((x) => x.name === 'fieldset' && 'disabled' in x.a)) return false;
  return says.test(text) ? true : NOT_NOW.test(text) ? false : undefined;
}
const ADD_TO_CART = /^add to cart$/i;

const metaOf = (html, name) => only(html, (a, tag) => tag === 'meta' && (a.property === name || a.itemprop === name))?.a.content;
/** A mark: what schema.org's word for the stock means. */
const stocked = (word) => {
  const said = /^(?:https?:\/\/schema\.org\/)?(\w+)$/.exec(String(word ?? '').trim())?.[1];
  return said === 'InStock' ? true : /^(OutOfStock|SoldOut|BackOrder|PreOrder|PreSale|Discontinued|LimitedAvailability|InStoreOnly|MadeToOrder|Reserved)$/.test(said) ? false : undefined;
};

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

const HUMAN = /are you (not )?(a |an )?(human|robot)|(verify|confirm|prove) (that )?you(.re| are)( not)? (a |an )?(human|robot)/i;
const HUMAN_CHECK = /just a moment|access denied|verify (that )?you are|attention required|pardon our interruption|security check|checking your browser/i;
const HUMAN_CHECK_AT = /siteclosed|captcha|challenge|blocked|access-denied|perimeterx/i;
const CLOSED = /maintenance|be (right )?back|temporarily|unavailable|\berror\b|\bsorry\b|try again|waiting room|\bqueue\b|sign ?in|log ?in|password/i;
const titleOf = (html) => words(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');

/** The store wants to know whether we're a person: we leave (check.mjs). */
export function asksForHuman({ url, text }, asked) {
  if ((HUMAN_CHECK_AT.test(url) && !HUMAN_CHECK_AT.test(asked)) || HUMAN_CHECK.test(titleOf(text)) || HUMAN.test(titleOf(text)) || /_cf_chl_opt|px-captcha|id="challenge-form"/.test(text)) return true;
  // An ordinary page may say it beside a form of its own.
  return !Object.values(ORDINARY).some((mark) => mark.test(text)) && HUMAN.test(words(markup(text)));
}

/** "Not found" or "gone" (404, 410): only the store itself can say it. */
export function saysGone({ url, status }, asked) {
  let host = '';
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') host = u.hostname.replace(/^www\./, '');
  } catch {
    // Not an address: not the store's.
  }
  return host === new URL(asked).hostname.replace(/^www\./, '') ? notFound('the store has no such item') : failed(`HTTP ${status} from ${host || 'elsewhere'}, not the store`);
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
    // The offer says it, or the product does.
    const conditions = [o.itemCondition, product.itemCondition].filter((c) => c !== undefined);
    if (conditions.some((c) => /(^|\/)(Used|Refurbished|Damaged)Condition$/.test(String(c)))) continue;
    if (conditions.some((c) => !/(^|\/)NewCondition$/.test(String(c))) || (condition && !conditions.length)) return failed('nothing says it is new');
    if (o.seller !== undefined && (!seller || o.seller?.name !== seller)) continue;
    if (o.availableDeliveryMethod !== undefined || o.validForMemberTier !== undefined || o.eligibleCustomerType !== undefined || o.businessFunction !== undefined) continue;
    const prices = listOf(o.priceSpecification);
    if (prices.some((s) => ['billingDuration', 'billingIncrement', 'billingStart', 'referenceQuantity', 'eligibleQuantity', 'membershipPointsEarned', 'validForMemberTier'].some((k) => s?.[k] !== undefined))) continue;
    // The only price it gives is its members'.
    if (prices.length && prices.every((s) => /(^|\/)MemberPrice$/.test(String(s?.priceType)))) continue;
    const odd = Object.keys(o).find((k) => !HARMLESS.has(k)) ?? prices.flatMap((s) => Object.keys(s ?? {})).find((k) => !HARMLESS_PRICE.has(k));
    if (odd) return failed(`its offer says "${odd.slice(0, 40)}", which we don't know`);
    ordinary.push(o);
  }
  if (!ordinary.length) return notSold('no ordinary offer from the store itself');
  if (ordinary.every((o) => stocked(o.availability) === false) && ordinary.some((o) => o.price === undefined)) return notSold('sold out');
  if (ordinary.length > 1) return failed(`${ordinary.length} offers for our product`);
  const [o] = ordinary;
  if (!sameAddress(o.url, url)) return failed(`its offer is for another page (${String(o.url).slice(0, 100)})`);
  if (o.priceCurrency !== 'USD' || listOf(o.priceSpecification).some((s) => s.priceCurrency !== 'USD')) return failed(`its price is in ${String(o.priceCurrency).slice(0, 10)}`);
  const cents = dollarsToCents(o.price);
  if (!cents) return failed(`price "${String(o.price).slice(0, 20)}" unreadable`);
  // Beside its price a store may give a "list" price. Any other price that differs contradicts it.
  if (listOf(o.priceSpecification).some((s) => dollarsToCents(s.price) !== cents && !/(^|\/)(ListPrice|StrikethroughPrice)$/.test(String(s.priceType)))) return failed('its offer gives several prices');
  // A day, and until its end wherever they are.
  const until = [o.priceValidUntil, ...listOf(o.priceSpecification).map((s) => s.validThrough)].find((t) => t !== undefined && !(Date.parse(t) + 36 * 3_600_000 > Date.now()));
  if (until !== undefined) return failed(`its price was good until ${String(until).slice(0, 30)}`);
  return judge(cents, { "the offer's availability": stocked(o.availability) });
}
/** The offer, and then what else the page must say before it counts as in stock. */
const confirmed = (read, check) => (read.status !== 'ok' || read.currentCents === null || !read.inStock ? read : check(read.currentCents));
const CONFLICT = failed("the page's own prices differ");

/** The box to buy it in says "IN STOCK", "LIMITED STOCK" or neither, and how many; the product data says InStock for the first two. */
export function readColamco(html, ours) {
  return confirmed(readOffer(ldBlocks(html, true), ours, { condition: true }), (cents) => {
    const page = markup(html);
    const box = only(page, has('product-buybox'));
    if (!box) return failed('no box to buy it in');
    const inside = part(page, box);
    const now = tags(inside, has('product-price-current')).map((t) => dollarsToCents(words(part(inside, t))));
    if (now.length !== 1 || now[0] !== cents) return CONFLICT;
    const chip = only(inside, has('product-stock-chip'));
    const says = chip && words(part(inside, chip));
    const left = only(inside, has('quantity_available'));
    return judge(cents, {
      'its stock mark': says === 'IN STOCK' && classes(chip.a).includes('in_stock') ? true : /limited/i.test(says) || NOT_NOW.test(says) ? false : undefined,
      'how many are available': left && counted(/^([\d,]+) available$/i.exec(words(part(inside, left)))?.[1] ?? null),
      '"Add to cart"': pressed(inside, only(inside, has('btn-add-to-cart')), ADD_TO_CART),
    });
  });
}

/** Its page counts what each of its shops has ("Store inventory"): we may order all of it. */
export function readCentralComputer(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours), (cents) => {
    const page = markup(html);
    if (dollarsToCents(metaOf(page, 'product:price:amount')) !== cents || metaOf(page, 'product:price:currency') !== 'USD') return CONFLICT;
    const form = only(page, (a, tag) => tag === 'form' && a['data-product-sku'] === ours.sku);
    const table = only(page, (a) => a.id === 'store_disp');
    const shops = table ? tags(part(page, table), has('Inventory_centent')).map((t) => words(part(page.slice(table.at), t))) : [];
    return judge(cents, {
      'its stock': either(metaOf(page, 'product:availability'), 'in stock', 'out of stock'),
      '"Add to Cart"': form && pressed(page, only(page, (a) => a.id === 'product-addtocart-button'), ADD_TO_CART),
      'how many its shops have': shops.length && shops.every((n) => /^\d+$/.test(n)) ? counted(shops.reduce((sum, n) => sum + Number(n), 0)) : undefined,
    });
  });
}

/** Its page data has each product's price too, and they have disagreed (Rival 3 Wireless Gen 2 Lavender, 2026-12-31). */
export function readSteelSeries(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours), (cents) => {
    const all = (pattern) => [...html.matchAll(pattern)].map((m) => m[1]);
    const own = all(/\\?"c_discountedProductPrice\\?"\s*:\s*([\d.]+)/g);
    // What it cost and costs: the one that counts now is marked.
    const now = all(/"price\\*"\s*:\s*([\d.]+)\s*,\s*\\*"isCurrent\\*"\s*:\s*true/g);
    if (!own.length || [...own, ...now].some((c) => dollarsToCents(c) !== cents)) return CONFLICT;
    // Most pages, not all, say whether it can be ordered.
    const orderable = [...html.matchAll(/\\?"id\\?"\s*:\s*\\?"([\w-]+)\\?"([^{}]*)(?:\{([^{}]*)\})?/g)].filter((m) => m[1] === ours.sku && /c_availabilityState/.test(m[2])).map((m) => /^\\?"orderable\\?"\s*:\s*(true|false)$/.exec(m[3] ?? '')?.[1]);
    const stickers = /\\?"stickers\\?"\s*:\s*\[/.test(html);
    return judge(cents, { 'whether it can be ordered': orderable.includes('false') ? false : orderable.length ? orderable.every((x) => x === 'true') || undefined : !stickers || undefined });
  });
}

/** Each colour is a page of its own here, by its address. The form has every colour's stock. */
export function readRetroFighters(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours, { seller: 'Retro Fighters' }), (cents) => {
    const page = markup(html);
    const form = only(page, (a, tag) => tag === 'form' && classes(a).includes('cart'));
    if (!form) return failed('no form to buy it');
    const button = pressed(page, only(page, has('single_add_to_cart_button')), ADD_TO_CART);
    const kind = (name) => tags(page, has(`product-type-${name}`)).length > 0;
    if (!('data-product_variations' in form.a)) {
      // One thing, with no colours to pick. How many can go in the cart is what they have; without a number they keep no count.
      if (!kind('simple') || kind('variable')) return failed('its colours are not in its form');
      const quantity = only(part(page, form), (a, tag) => tag === 'input' && a.name === 'quantity');
      const note = only(page, (a, tag) => tag === 'p' && classes(a).includes('stock'));
      return judge(cents, { 'its stock': note && either(words(part(page, note)).toLowerCase(), 'in stock', 'out of stock'), '"Add to cart"': button, 'how many can be bought': quantity && plenty(quantity.a.max ?? null) });
    }
    let colours;
    try {
      colours = JSON.parse(form.a['data-product_variations']);
    } catch {
      return failed('its colours are unreadable');
    }
    const mine = Array.isArray(colours) ? colours.filter((c) => c.sku === ours.sku) : [];
    if (mine.length !== 1) return failed(`our colour is in its form ${mine.length} times`);
    const [own] = mine;
    if (dollarsToCents(own.display_price) !== cents) return CONFLICT;
    return judge(cents, {
      'its colour in stock': either(own.is_in_stock, true, false),
      'its colour for sale': either(own.is_purchasable, true, false),
      'its colour shown': either(own.variation_is_visible, true, false),
      'its colour active': either(own.variation_is_active, true, false),
      'no back-orders': either(own.backorders_allowed, false, true),
      'how many it has': plenty(own.max_qty),
      '"Add to cart"': button,
    });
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
const cartButton = (page) => pressed(page, only(page, (a) => a.id === 'form-action-addToCart'), ADD_TO_CART);
/** What both say of the stock. A note beside it that we don't know may be anything. */
const shopMarks = (data, page) => ({
  'its stock': either(data.instock, true, false),
  'that it is for sale': either(data.purchasable, true, false),
  'a note on its stock': [data.stock_message, data.purchasing_message].reduce((so, note) => (so === false || !note ? so : NOT_NOW.test(note) ? false : undefined), true),
  'how many it has': data.stock === undefined ? undefined : plenty(data.stock),
  '"Add to Cart"': cartButton(page),
});

export function readVideogamesNewYork(html, ours) {
  return confirmed(readOffer(ldBlocks(html), ours, { condition: true }), (cents) => {
    const data = shopData(html);
    if (!data) return failed('no product data on the page');
    if (data.sku && data.sku !== ours.sku) return failed(`its data is for ${String(data.sku).slice(0, 60)}`);
    const price = shopPrice(data);
    if (typeof price !== 'number') return price;
    if (price !== cents) return CONFLICT;
    return judge(cents, { ...shopMarks(data, markup(html)), 'how many are on hand': counted(data.available_on_hand ?? null), 'how many are for sale': counted(data.available_to_sell ?? null) });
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
  if (!data || new Set(own).size !== 1 || !/^\d+$/.test(own[0])) return failed('no product data on the page');
  if (own[0] !== id) return notFound(`the page is for product ${own[0].slice(0, 20)}, not ${id}`);
  if (!sameAddress(metaOf(page, 'og:url'), url)) return failed('the page does not say it is the one we asked for');

  const groups = tags(page, (a) => 'data-product-attribute' in a).map((g) => part(page, g));
  let mine;
  let rest = groups;
  if (option) {
    const named = groups.flatMap((g) => stoneAgeOptions(g).filter((o) => o.label === option).map((o) => ({ ...o, g })));
    if (!named.length) {
      // Gone only where the page still names its choices as it did, and ours is none of them.
      const choices = groups.filter((g) => !declined(g)).map((g) => ({ all: optionTags(g).length, read: stoneAgeOptions(g) }));
      const known = choices.length > 0 && choices.every((c) => c.read.length > 0 && c.read.length === c.all && c.read.every((o) => !`${o.label} ${o.text}`.toLowerCase().includes(option.toLowerCase())));
      return known ? notFound(`no "${option}" on its page any more`) : failed('its choices are not on the page as we know them');
    }
    if (named.length > 1) return failed(`"${option}" is on its page ${named.length} times`);
    if (/\$\s?\d/.test(named[0].text)) return failed(`"${option}" has a price of its own`);
    mine = named[0];
    rest = groups.filter((g) => g !== named[0].g);
  }
  // An extra to add ("Add Dongle Support Brace") is nothing to us while the page has chosen "no" itself.
  if (!rest.every(declined)) return failed(`it comes in ${rest.flatMap(stoneAgeOptions).map((o) => o.label).join(', ').slice(0, 100) || 'several kinds'} and nothing says which is ours`);

  const listed = (k) => (Array.isArray(data[k]) ? data[k].map(String).includes(mine.id) : undefined);
  const marks = {
    ...shopMarks(data, page),
    ...(option && {
      'its colour in stock': listed('in_stock_attributes'),
      // Pages may leave out which can be bought: the in-stock list and the page's own "purchasable" say it.
      'its colour for sale': data.available_variant_values === undefined || listed('available_variant_values'),
      'its colour not turned off': mine.off ? false : either(listed('disabled_option_values'), false, true),
    }),
  };
  const cents = shopPrice(data);
  if (typeof cents === 'number') {
    const heading = only(page, (a) => a.itemprop === 'offers' && has('price-section--withoutTax')(a));
    if (!heading || dollarsToCents(metaOf(part(page, heading), 'price')) !== cents || dollarsToCents(metaOf(page, 'product:price:amount')) !== cents) return CONFLICT;
  }
  return judge(cents, marks);
}
function declined(group) {
  const chosen = tags(group, (a, tag) => (tag === 'input' && 'checked' in a) || (tag === 'option' && 'selected' in a));
  return chosen.length === 1 && stoneAgeOptions(group).some((o) => o.id === chosen[0].a.value && /^no(ne)?$/i.test(o.label));
}
const optionTags = (html) => tags(html, (a, tag) => 'data-product-attribute-value' in a && (tag === 'label' || tag === 'option'));
/** A page's choices: [{ id, label, text, off }]. `text`: all it says of it. `off`: it can't be picked. */
export function stoneAgeOptions(html) {
  const seen = new Map();
  for (const t of optionTags(html)) {
    const id = t.a['data-product-attribute-value'];
    const own = part(html, t);
    const text = words(own);
    const label = tags(own.slice(1), (a) => a.title)[0]?.a.title ?? text;
    const dead = (a) => 'disabled' in a || classes(a).includes('unavailable') || classes(a).includes('disabled');
    if (/^\d+$/.test(id) && label) seen.set(id, { id, label, text, off: dead(t.a) || tags(html, (a, tag) => tag === 'input' && a.value === id).some((i) => dead(i.a)) });
  }
  return [...seen.values()];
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
  // "Add to cart" also takes pre-orders here: a day still to come says it is one.
  const out = metaOf(own, 'releaseDate');
  // It stops at what they have, or at what they sell to one person: under five may be either, so it isn't enough.
  const most = tags(own, (a, tag) => tag === 'input' && /\[quantity\]$/.test(a.name ?? '')).map((t) => t.a.max);
  const marks = {
    "the offer's availability": stocked(metaOf(its, 'availability')),
    '"Add to cart"': pressed(own, only(own, has('btn-buy')), ADD_TO_CART),
    'that it is out': out === undefined || !(Date.parse(out) > Date.now()),
    'how many can be bought': new Set(most).size === 1 ? counted(most[0] ?? null) : undefined,
  };
  if (!cents) return judge(undefined, marks);
  if (metaOf(its, 'priceCurrency') !== 'USD' || metaOf(page, 'product:price:currency') !== 'USD') return failed('its price is not in US dollars');
  const seen = only(its, has('product-detail-price'));
  const now = seen && only(part(its, seen), has('price'));
  if (dollarsToCents(metaOf(page, 'product:price:amount')) !== cents || !now || dollarsToCents(words(part(part(its, seen), now))) !== cents) return CONFLICT;
  return judge(cents, marks);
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
  if (main.a['data-gtm-variant-id'] !== sku) return failed(`it shows ${String(main.a['data-gtm-variant-id']).slice(0, 60)}`);
  const box = part(page, main);
  const one = (fits) => only(box, fits);
  const cart = one((a) => a.id === 'add-to-cart-btn-block');
  // Two buttons it keeps hidden while it sells it.
  const away = (tag) => (tag ? !shown(box, tag) : undefined);
  const later = tags(box, (a) => 'data-hasbackorder' in a).map((t) => t.a['data-hasbackorder'].toLowerCase());
  const marks = {
    'that it is still made': either(main.a['data-eol-status'], 'False', 'True'),
    'that it is available': either(main.a['data-is-available'], 'True', 'False'),
    'that it is not sold out': either(main.a['data-out-of-stock'], 'False', 'True'),
    'its stock': either(cart?.a['data-instock'], 'True', 'False'),
    'no pre-order': either(cart?.a['data-ispreorder'], 'False', 'True'),
    'no back-order': later.includes('true') || tags(box, has('backorder-alert')).length ? false : later.length && later.every((x) => x === 'false') ? true : undefined,
    'how many are on hand': counted(one((a) => 'data-onhand' in a)?.a['data-onhand'] ?? null),
    '"Add to Cart"': pressed(box, one((a) => a.id === 'AddToCart'), ADD_TO_CART),
    'no "Out of Stock"': away(one((a) => a.id === 'OutOfStock')),
    'no "Coming Soon"': away(one(has('coming-soon-btn-wrapper'))),
  };
  const price = one((a) => 'data-gtm-product-price' in a);
  const cents = dollarsToCents(price?.a['data-gtm-product-price']);
  if (!cents) return judge(undefined, marks);
  // The box shows it, alone or beside a higher one it used to be.
  const seen = [...words(part(box, price)).matchAll(/\$\s?([\d,]+\.\d\d)/g)].map((m) => dollarsToCents(m[1]));
  return seen.length && Math.min(...seen) === cents ? judge(cents, marks) : CONFLICT;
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
