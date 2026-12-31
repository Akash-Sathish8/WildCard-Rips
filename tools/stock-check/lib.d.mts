// Types for lib.mjs, for the tests in apps/api/test/stock-check.test.ts.
export type Read =
  | { status: 'ok'; regularCents: number; currentCents: number; inStock: boolean | null }
  | { status: 'notfound'; why: string }
  | { status: 'error'; why: string };

export function ok(regularCents: number, currentCents: number | null, inStock: boolean | null): Read;
export function notFound(why: string): Read;
export function failed(why: string): Read;
export function dollarsToCents(v: unknown): number | null;
export function schemaInStock(availability: unknown): boolean | null;
export function ldOffers(blocks: string[]): Array<Record<string, unknown>>;
export function readLd(blocks: string[], sku?: string): Read;
export function readApple(blocks: string[], sku: string): Read;
export function readEkster(blocks: string[], sku: string): Read;
export function readUlta(blocks: string[], html: string, sku: string): Read;
export function readPga(blocks: string[], html: string): Read;
export function readNordstrom(blocks: string[], html: string): Read;
export function readSephora(linkStore: unknown, skuId: string): Read;
export function readTarget(json: unknown, tcin: string, knownCents: number): Read;

export function readMiniatureMarket(html: string, sku: string): Read;
export function readPowerA(html: string): Read;
export function readElectronicExpress(html: string, id: string | undefined): Read;
export function readStoneAge(html: string, option: string | null): Read;
export function stoneAgeOptions(html: string): Array<{ id: string; label: string }>;

export const MIN_READ_SHARE: number;

export interface Product {
  key: string;
  retailer: string;
  valueCents: number;
  /** Not read at the store: never in the feed. */
  fixed?: boolean;
  /** Worth what its store sells it for today (a sale counts), not its regular price. */
  salePriced?: boolean;
  /** In its packs only while its store has it (Gaming): "sold out" and "gone" are always sent. */
  onlyInStock?: boolean;
}
export interface FeedRow {
  key: string;
  /** None on a row that only says the stock. */
  retailCents?: number;
  /** The store's regular price: above retailCents, a sale. */
  regularCents?: number;
  costCents?: number;
  inStock: boolean | null;
  gone?: true;
  source: string;
  asOf: string;
}
export interface StoreSummary {
  products: number;
  /** Of them, the ones not read. */
  fixed: number;
  read: number;
  soldOut: number;
  notFound: number;
  failed: number;
  failures: string[];
  trusted: boolean;
}
export function buildFeed(input: { products: Product[]; reads: Record<string, Read & { readAfter?: number }> }): { rows: FeedRow[]; stores: Record<string, StoreSummary> };
export function feedCsv(rows: FeedRow[], claim: string): string;
export function ldBlocks(html: string, unquoted?: boolean): string[];
export function readExact(blocks: readonly string[], ours: { sku?: string; url: string }): Read;
