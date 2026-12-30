/**
 * Where ops buy a won item, for the ship email. Every catalog but fragrances records the store and
 * the store's own item number on the item itself (attributes.retailer, attributes.retailerSku);
 * fragrances have FragranceNet's item number in the catalog. Until 2026-12-17 only fragrances were
 * looked up, so a LEGO or Tech win told ops to "Buy this bottle" with a FragranceNet search.
 */
import type { BuyFrom, ShippableItem } from '@rip/core';
import { fragranceNetLink } from './catalog';

const q = encodeURIComponent;
// A product page path, with any query that picks a colour or size kept as it is ("qck?color=black&mousepadSize=small").
const pathOf = (path: string) => {
  const [page = '', query] = path.replace(/^\/+/, '').split(/\?(.*)/s);
  const parts = page.split('/').map(q).join('/');
  return query === undefined ? parts : `${parts}?${new URLSearchParams(query).toString()}`;
};

/** Apple's "item number" is its product page; these moved. */
const APPLE_PAGES: Record<string, string> = { 'vision-pro': 'apple-vision-pro', 'watch-ultra': 'watch' };

/**
 * Each store's name and the page for one of its item numbers: the product's own page where the number
 * alone opens it, else the store's search for the number. Checked 2026-12-17 for Apple, Target,
 * PGA TOUR Superstore and Nordstrom; LEGO and Sephora refuse automated visits, so click those once.
 */
export const STORES: Record<string, { name: string; url: (sku: string) => string }> = {
  apple: { name: 'Apple', url: (sku) => /^[A-Z0-9]+\/A$/.test(sku) ? `https://www.apple.com/shop/product/${sku.toLowerCase()}` : `https://www.apple.com/${q(APPLE_PAGES[sku] ?? sku)}/` },
  target: { name: 'Target', url: (sku) => `https://www.target.com/p/-/A-${q(sku)}` },
  pgatss: { name: 'PGA TOUR Superstore', url: (sku) => `https://www.pgatoursuperstore.com/search?q=${q(sku)}` },
  lego: { name: 'LEGO', url: (sku) => `https://www.lego.com/en-us/search?q=${q(sku)}` },
  sephora: { name: 'Sephora', url: (sku) => `https://www.sephora.com/search?keyword=${q(sku)}` },
  ulta: { name: 'Ulta', url: (sku) => `https://www.ulta.com/search?search=${q(sku)}` },
  ekster: {
    name: 'Ekster',
    url: (sku) => {
      const [model, variant] = sku.split(':');
      return `https://www.ekster.com/products/${q(model!)}?variant=${q(variant ?? '')}`;
    },
  },
  nordstrom: { name: 'Nordstrom', url: (sku) => `https://www.nordstrom.com/s/${q(sku)}` },
  jmbullion: { name: 'JM Bullion', url: (sku) => `https://www.jmbullion.com/${q(sku)}/` },
  // Gaming: each store's search for the UPC, SKU or model on the item (not checked; product URLs are in docs/designs/gaming-prices.csv).
  nintendo: { name: 'Nintendo Store', url: (sku) => `https://www.nintendo.com/us/search/#q=${q(sku)}` },
  gamestop: { name: 'GameStop', url: (sku) => `https://www.gamestop.com/search/?q=${q(sku)}` },
  playstation: { name: 'PlayStation Direct', url: (sku) => `https://direct.playstation.com/en-us/search?q=${q(sku)}` },
  xbox: { name: 'Xbox', url: (sku) => `https://www.xbox.com/en-US/search/results?q=${q(sku)}` },
  logitech: { name: 'Logitech G', url: (sku) => `https://www.logitechg.com/en-us/search.html?q=${q(sku)}` },
  funko: { name: 'Funko', url: (sku) => `https://funko.com/search?q=${q(sku)}` },
  // Razer refused a scripted read (403): checked by hand only, held until its legal and business checks clear.
  razer: { name: 'Razer', url: (sku) => `https://www.razer.com/search/${q(sku)}` },
  // Maker stores whose own search finds the exact item by its SKU.
  stoneagegamer: { name: 'Stone Age Gamer', url: (sku) => `https://stoneagegamer.com/search.php?search_query=${q(sku)}` },
  // 8BitDo answered a helper with a 429: checked by hand only, never opened by a script again.
  '8bitdo': { name: '8BitDo', url: (sku) => `https://shop.8bitdo.com/search?q=${q(sku)}` },
  // Maker stores whose search does not find an item by SKU: the item number is the product page's path.
  powera: { name: 'PowerA', url: (path) => `https://www.powera.com/${pathOf(path)}` },
  glorious: { name: 'Glorious', url: (path) => `https://www.gloriousgaming.com/${pathOf(path)}` },
  keychron: { name: 'Keychron', url: (path) => `https://www.keychron.com/${pathOf(path)}` },
  // eStarland refused a scripted read (403): checked by hand only, never opened by a script.
  estarland: { name: 'eStarland', url: (path) => `https://www.estarland.com/${pathOf(path)}` },
  // HORI cancels orders whose billing and shipping addresses differ, so it can't ship to winners: checked by hand only.
  colamco: { name: 'Colamco', url: (path) => `https://www.colamco.com/${pathOf(path)}` },
  hori: { name: 'HORI', url: (path) => `https://stores.horiusa.com/${pathOf(path)}` },
  steelseries: { name: 'SteelSeries', url: (path) => `https://steelseries.com/${pathOf(path)}` },
  // Retro Fighters: the path keeps the colour (?attribute_pa_color=...).
  retrofighters: { name: 'Retro Fighters', url: (path) => `https://retrofighters.com/${pathOf(path)}` },
  centralcomputer: { name: 'Central Computers', url: (path) => `https://www.centralcomputer.com/${pathOf(path)}` },
  ultrapro: { name: 'Ultra PRO', url: (sku) => `https://ultrapro.com/search?q=${q(sku)}` },
  // Miniature Market's own search form (its search answered only a maintenance page on 2026-12-30).
  miniaturemarket: { name: 'Miniature Market', url: (sku) => `https://www.miniaturemarket.com/search?search=${q(sku)}` },
  // Micro Center refuses scripted requests and requires matching billing and shipping addresses: its rows are needs_manual_or_feed_check only, never a live-checked buy.
  microcenter: { name: 'Micro Center', url: (sku) => `https://www.microcenter.com/search/search_results.aspx?Ntt=${q(sku)}` },
  // Antonline challenged our reader and its retail orders are "not for resale": its rows are needs_manual_or_feed_check only.
  // Antonline: a product path ("Sony/Accessories/.../1534258") opens the item; anything else goes to its search page.
  antonline: { name: 'Antonline', url: (sku) => `https://www.antonline.com/${sku.includes('/') ? sku.split('/').map(q).join('/') : q(sku.replace(/\s+/g, '_'))}` },
  asmodee: { name: 'Asmodee', url: (sku) => `https://store.asmodee.com/search?q=${q(sku)}` },
};

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The store for an item, or null when nothing says. `fragranceSkus`: FragranceNet's item number by product key. */
export function buyFrom(item: ShippableItem, fragranceSkus: ReadonlyMap<string, string>): BuyFrom | null {
  const retailer = text(item.attributes.retailer);
  const sku = text(item.attributes.retailerSku);
  if (retailer && sku) {
    const store = STORES[retailer];
    // The exact version to order ("Right-handed · 34 in"), which the title leaves out. LEGO's only repeats the number.
    const spec = text(item.attributes.spec);
    return { store: store?.name ?? retailer, itemNumber: sku, url: store?.url(sku) ?? null, spec: spec && !spec.includes(sku) ? spec : null };
  }
  if (item.categoryId !== 'fragrances') return null;
  const fragrance = item.productKey ? fragranceSkus.get(item.productKey) : undefined;
  return { store: 'FragranceNet', itemNumber: fragrance ?? null, url: fragranceNetLink(fragrance ?? item.title), spec: null };
}
