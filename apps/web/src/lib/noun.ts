/** What items are called in copy. Pure (no API), so plain functions and tests can use it. */
import type { CategoryManifest } from '../api/types';

export interface Noun {
  one: string;
  many: string;
}

export const ITEM_NOUN: Noun = { one: 'item', many: 'items' };

/** The noun for app-wide copy: the category's when there is one, "item" once there are several. */
export function nounFor(categories: readonly CategoryManifest[] | undefined): Noun {
  return categories?.length === 1 ? categories[0]!.noun : ITEM_NOUN;
}

/** "1 bottle", "3 bottles". */
export function countOf(n: number, noun: Noun): string {
  return `${n} ${n === 1 ? noun.one : noun.many}`;
}

/** "a bottle", "an item". */
export function aNoun(noun: Noun): string {
  return `${/^[aeiou]/i.test(noun.one) ? 'an' : 'a'} ${noun.one}`;
}

export const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
