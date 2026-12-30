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

export const CARRY_DAYS: number;
export const MIN_READ_SHARE: number;
export const MAX_SOLD_OUT_SHARE: number;

export interface Product {
  key: string;
  retailer: string;
  valueCents: number;
  /** Not read at the store: keeps its value and counts as in stock. */
  fixed?: boolean;
  /** Worth what its store sells it for today (a sale counts), not its regular price. */
  salePriced?: boolean;
}
export interface Reading {
  regularCents: number;
  currentCents: number;
  inStock: boolean | null;
  readAt: string;
  stockReadAt?: string;
}
export interface FeedRow {
  key: string;
  retailCents: number;
  costCents: number;
  inStock: boolean | null;
  source: string;
  asOf: string;
  /** A sale started or ended (the store's regular price is about what it was): not held, however big. */
  saleMove?: boolean;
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
  stockTrusted: boolean;
}
export function buildFeed(input: { products: Product[]; reads: Record<string, Read>; state: Record<string, Reading>; today: Date | string; fixed?: string[] }): {
  rows: FeedRow[];
  state: Record<string, Reading>;
  stores: Record<string, StoreSummary>;
  changes: { soldOut: string[]; back: string[]; prices: Array<{ key: string; from: number; to: number }>; dropped: string[]; carried: number };
};
export function feedCsv(rows: FeedRow[]): string;
