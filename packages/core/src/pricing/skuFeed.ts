import type { Cents } from '../money';
import { FeedError, type FeedRow, type PriceFeed } from './feed';

/**
 * A supplier's own price file, keyed by its SKU (FragranceNet's drop-ship feed, say), turned into
 * our FeedRows with the retail rule (docs/fragrance-prices.md, tools/catalog/fn_verify.py):
 *
 *   value = the higher of the supplier's retail (MSRP) and its selling price, capped at
 *           MAX_RETAIL_MARKUP x the selling price; with no retail column, the selling price
 *   cost  = the cost column (a dealer price) when there is one, else the selling price
 *
 * Columns are found by header name, case- and punctuation-blind, so the file needs no reshaping:
 *   sku       sku, item, item_number, product_id
 *   price     price, our_price, sale_price, selling_price  (required)
 *   retail    retail, retail_price, msrp, list_price
 *   cost      cost, dealer_price, wholesale, wholesale_price
 *   stock     in_stock, instock, available, qty, quantity, stock (a count > 0 or yes/true)
 * Money is dollars ("$1,234.50" is fine) or, in a column whose name ends in _cents, cents.
 * Comma or tab separated. SKUs we don't carry are ignored; a product whose SKU is missing from the
 * file is left out (the reprice keeps its current price and counts it against coverage).
 */
export const MAX_RETAIL_MARKUP = 3n;

const ALIASES = {
  sku: ['sku', 'item', 'itemnumber', 'itemno', 'productid'],
  price: ['price', 'ourprice', 'saleprice', 'sellingprice', 'pricecents', 'ourpricecents'],
  retail: ['retail', 'retailprice', 'msrp', 'listprice', 'retailcents', 'retailpricecents', 'msrpcents'],
  cost: ['cost', 'dealerprice', 'wholesale', 'wholesaleprice', 'costcents', 'dealerpricecents'],
  stock: ['instock', 'available', 'availability', 'qty', 'quantity', 'stock'],
} as const;

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

function splitLine(line: string, sep: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      cells.push(cell);
      cell = '';
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

/** Cents from "$1,234.5" (dollars) or "123450" (a _cents column). Null when empty or zero. */
function money(text: string, isCents: boolean, at: string): Cents | null {
  const t = text.replace(/[$,\s]/g, '');
  if (t === '') return null;
  if (isCents) {
    if (!/^\d+$/.test(t)) throw new FeedError(`${at}: "${text}" is not whole cents`);
    return BigInt(t) || null;
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) throw new FeedError(`${at}: "${text}" is not a dollar amount`);
  const cents = BigInt(m[1]!) * 100n + BigInt((m[2] ?? '').padEnd(2, '0') || '0');
  return cents || null;
}

function stock(text: string): boolean | null {
  const t = text.toLowerCase();
  if (t === '') return null;
  if (/^\d+$/.test(t)) return Number(t) > 0;
  if (['yes', 'true', 'y', 'in stock', 'instock', 'available'].includes(t)) return true;
  if (['no', 'false', 'n', 'out of stock', 'outofstock', 'unavailable', 'sold out'].includes(t)) return false;
  return null;
}

export interface SkuFeedOptions {
  /** Our product keys for each supplier SKU (CatalogProduct.supplierSku). */
  keysBySku: ReadonlyMap<string, readonly string[]>;
  source: string;
  asOf: Date;
}

export function parseSkuFeed(text: string, opts: SkuFeedOptions): FeedRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new FeedError('Supplier feed is empty');
  const sep = lines[0]!.includes('\t') ? '\t' : lines[0]!.includes('|') && !lines[0]!.includes(',') ? '|' : ',';
  const header = splitLine(lines[0]!, sep).map(norm);
  const find = (names: readonly string[]) => header.findIndex((h) => names.includes(h));
  const col = { sku: find(ALIASES.sku), price: find(ALIASES.price), retail: find(ALIASES.retail), cost: find(ALIASES.cost), stock: find(ALIASES.stock) };
  if (col.sku < 0) throw new FeedError(`Supplier feed has no SKU column (looked for ${ALIASES.sku.join(', ')})`);
  if (col.price < 0) throw new FeedError(`Supplier feed has no price column (looked for ${ALIASES.price.join(', ')})`);
  const cents = (i: number) => i >= 0 && header[i]!.endsWith('cents');

  const rows: FeedRow[] = [];
  const seen = new Set<string>();
  for (let n = 1; n < lines.length; n++) {
    const cells = splitLine(lines[n]!, sep);
    const sku = cells[col.sku] ?? '';
    const keys = opts.keysBySku.get(sku);
    if (!keys?.length || seen.has(sku)) continue;
    seen.add(sku);
    const at = `line ${n + 1} (SKU ${sku})`;
    const price = money(cells[col.price] ?? '', cents(col.price), at);
    if (price === null) continue; // no price today: keep yesterday's
    const retail = col.retail >= 0 ? money(cells[col.retail] ?? '', cents(col.retail), at) : null;
    const cost = col.cost >= 0 ? money(cells[col.cost] ?? '', cents(col.cost), at) : null;
    let value = retail !== null && retail > price ? retail : price;
    if (value > price * MAX_RETAIL_MARKUP) value = price * MAX_RETAIL_MARKUP;
    const inStock = col.stock >= 0 ? stock(cells[col.stock] ?? '') : null;
    for (const productKey of keys) {
      rows.push({ productKey, retailCents: value, costCents: cost ?? price, inStock, source: opts.source, asOf: opts.asOf });
    }
  }
  return rows;
}

/** A SKU-keyed supplier feed read by `read` (an HTTPS URL, usually). */
export function skuFeed(name: string, read: () => Promise<string>, keysBySku: () => Promise<ReadonlyMap<string, readonly string[]>>, now: () => Date): PriceFeed {
  return {
    name,
    load: async () => {
      const asOf = now();
      return parseSkuFeed(await read(), { keysBySku: await keysBySku(), source: name, asOf });
    },
  };
}
