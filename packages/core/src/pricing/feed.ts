import type { Cents } from '../money';

/**
 * One product's quote from a price feed: a dropship supplier's catalog, or a CSV in our format.
 * retailCents is the supplier's own selling price (never an MSRP field); the app shows it rounded
 * up to the dollar. costCents is what the supplier charges us, for margin checks only.
 */
export interface FeedRow {
  productKey: string;
  retailCents: Cents;
  costCents: Cents | null;
  /** Null when the feed doesn't say. False (sold out) never takes a bottle out of its pack: a win is flagged SOLD_OUT_WIN. */
  inStock: boolean | null;
  /** The store no longer has a page for it, or ours isn't on it any more. */
  gone?: true;
  source: string;
  asOf: Date;
  /** The store's regular price, when the feed gives it. Above retailCents: a sale. */
  regularCents?: Cents;
  /** The catalog's regular price, for a product worth its store's sale price: what a sale is judged by. Never from a feed. */
  catalogCents?: Cents;
}

/** Where the daily job gets prices. A supplier adapter implements this and emits FeedRows. */
export interface PriceFeed {
  readonly name: string;
  /** The categories this feed prices; undefined = every category. */
  readonly categories?: readonly string[];
  load(): Promise<FeedRow[]>;
}

export class FeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FeedError';
  }
}

const HEADER = ['product_key', 'retail_cents', 'cost_cents', 'in_stock', 'source', 'as_of'] as const;

function splitCsvLine(line: string): string[] {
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
    else if (ch === ',') {
      cells.push(cell);
      cell = '';
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

const INT = /^\d+$/;

/**
 * Parse a price feed CSV:
 *
 *   product_key,retail_cents,cost_cents,in_stock,source,as_of
 *   creed-aventus-edp-100,70999,,true,fragrancenet,2026-11-09
 *
 * cost_cents and in_stock may be empty. Under a claim, a row of a `stockOnly` product may only say the
 * stock (in_stock "false", or "gone": no page for it any more) and leave out its price: it is then 0, which is no quote anywhere. An optional regular_cents column has the store's regular price. With
 * `claim` (a store's readings), as_of is seconds after that claim, "<claim id>+90": the machine that read them
 * needs no right clock, and a file read under another claim is refused. Throws FeedError naming the line on anything malformed,
 * so a bad file never reaches prices.
 */
export function parseFeedCsv(text: string, claim?: { id: string; at: Date; stockOnly?: (productKey: string) => boolean }): FeedRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new FeedError('Price feed is empty');
  const header = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const missing = HEADER.filter((h) => !header.includes(h));
  if (missing.length) throw new FeedError(`Price feed header is missing: ${missing.join(', ')}`);
  const col = (name: (typeof HEADER)[number]) => header.indexOf(name);

  const rows: FeedRow[] = [];
  const seen = new Set<string>();
  for (let n = 1; n < lines.length; n++) {
    const cells = splitCsvLine(lines[n]!);
    const at = `line ${n + 1}`;
    const key = cells[col('product_key')] ?? '';
    if (!key) throw new FeedError(`${at}: product_key is empty`);
    if (seen.has(key)) throw new FeedError(`${at}: ${key} appears twice`);
    seen.add(key);

    const retail = cells[col('retail_cents')] ?? '';
    const stock = (cells[col('in_stock')] ?? '').toLowerCase();
    const mayLackPrice = !!claim?.stockOnly?.(key);
    const gone = mayLackPrice && stock === 'gone';
    const stockOnly = retail === '' && mayLackPrice && (gone || stock === 'false');
    if (!stockOnly && (!INT.test(retail) || BigInt(retail) <= 0n)) throw new FeedError(`${at}: retail_cents "${retail}" is not a positive whole number of cents`);
    const cost = cells[col('cost_cents')] ?? '';
    if (cost !== '' && !INT.test(cost)) throw new FeedError(`${at}: cost_cents "${cost}" is not a whole number of cents`);
    if (!gone && !['', 'true', 'false', '1', '0', 'yes', 'no'].includes(stock)) throw new FeedError(`${at}: in_stock "${stock}" must be true, false or empty`);
    const source = cells[col('source')] ?? '';
    if (!source) throw new FeedError(`${at}: source is empty`);
    const asOfText = cells[col('as_of')] ?? '';
    const seconds = claim && asOfText.startsWith(`${claim.id}+`) ? asOfText.slice(claim.id.length + 1) : '';
    if (claim && !INT.test(seconds)) throw new FeedError(`${at}: as_of "${asOfText}" was not read under the claim ${claim.id}`);
    const asOf = claim ? new Date(claim.at.getTime() + Number(seconds) * 1000) : new Date(asOfText);
    if (!asOfText || Number.isNaN(asOf.getTime())) throw new FeedError(`${at}: as_of "${asOfText}" is not a date`);

    const regularAt = header.indexOf('regular_cents');
    const regular = regularAt < 0 ? '' : (cells[regularAt] ?? '');
    if (regular !== '' && !INT.test(regular)) throw new FeedError(`${at}: regular_cents "${regular}" is not a whole number of cents`);

    rows.push({
      productKey: key,
      retailCents: stockOnly ? 0n : BigInt(retail),
      costCents: cost === '' ? null : BigInt(cost),
      inStock: stock === '' ? null : ['true', '1', 'yes'].includes(stock),
      ...(gone ? { gone } : {}),
      source,
      asOf,
      ...(regular !== '' ? { regularCents: BigInt(regular) } : {}),
    });
  }
  return rows;
}

/** A feed read from CSV text fetched by `read` (a file, or an HTTPS URL). */
export function csvFeed(name: string, read: () => Promise<string>): PriceFeed {
  return { name, load: async () => parseFeedCsv(await read()) };
}
