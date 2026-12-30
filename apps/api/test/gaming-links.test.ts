import { describe, expect, it } from 'vitest';
import { GAMING_SOURCES } from '@rip/category-gaming';
import { consolePlatform, NEVER, PATH_STORES, retailerSku } from '../../../tools/catalog/gaming-packs';
import { STORES } from '../src/buy-from';

// The Gaming pack builder saves each product's retailerSku; the ship email turns it back into a buy link.
// For every Gaming store the two must agree, so a new store can't be added to one side only. Nothing is opened.
describe('gaming builder and buy links', () => {
  // Stores barred in every mode (NEVER) never reach the catalog, so the builder writes no item number for them.
  it.each(GAMING_SOURCES.filter((s) => !NEVER.includes(s)))('%s: the saved retailerSku leads back to the product', (store) => {
    const link = STORES[store];
    expect(link, `${store} has no entry in buy-from.ts STORES`).toBeDefined();
    const origin = new URL(link!.url('x')).origin;
    const row = { key: `g-${store}-test`, store, id: 'AB-1234/5', url: `${origin}/made-up/product-page-1234` };
    const url = link!.url(retailerSku(row));
    if (PATH_STORES.has(store)) expect(url).toBe(row.url);
    else expect(url.startsWith(origin) && url.includes(encodeURIComponent(row.id))).toBe(true);
  });

  it('refuses a product with no item number or path, and a console platform over 40 characters', () => {
    expect(() => retailerSku({ key: 'g-x', store: 'ultrapro', id: ' ', url: 'https://ultrapro.com/products/x' })).toThrow('No item number for the buy link on g-x');
    expect(() => retailerSku({ key: 'g-y', store: 'estarland', id: '', url: 'https://www.estarland.com/' })).toThrow('No product page path for the buy link on g-y');
    expect(retailerSku({ key: 'g-z', store: 'estarland', id: '', url: 'https://www.estarland.com/made-up-product-123456' })).toBe('made-up-product-123456');
    const variant = { key: 'g-steelseries-v', store: 'steelseries', id: '', url: 'https://steelseries.com/gaming-mousepads/qck?color=black&mousepadSize=small' };
    expect(STORES.steelseries!.url(retailerSku(variant))).toBe(variant.url);
    expect(consolePlatform('Nintendo Switch')).toBe('Nintendo Switch');
    expect(() => consolePlatform('Nintendo Switch OLED Model with Neon Blue and Neon Red Joy-Con')).toThrow('the catalog allows 40');
  });
});
