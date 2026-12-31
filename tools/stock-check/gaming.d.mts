// Types for gaming.mjs, for the tests in apps/api/test/gaming-stores.test.ts.
import type { Read } from './lib.mjs';

/** A product's line in gaming-pages.json: its page, and the store's number for it. */
export interface Ours {
  url: string;
  sku?: string;
  /** Stone Age Gamer's number for the product. */
  id?: string;
  /** Which of its colours or sizes. */
  option?: string;
}
export interface Answer {
  url: string;
  text: string;
}
export const GAMING_READERS: Record<string, (html: string, ours: Ours) => Read>;
export function readGaming(store: string, answer: Answer, ours: Ours): Read;
export function asksForHuman(answer: Answer, asked: string): boolean;
export function saysGone(answer: { url: string; status: number }, asked: string): Read;
export function ledElsewhere(answer: Answer, asked: string, store: string): Read;
export function sameAddress(theirs: string | undefined, ours: string): boolean;
export function stoneAgeOptions(html: string): Array<{ id: string; label: string }>;
