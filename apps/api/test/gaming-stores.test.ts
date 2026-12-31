import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import catalog from '../../../packages/categories/gaming/data/catalog.json' with { type: 'json' };
import { ldBlocks, readElectronicExpress, readLd, readMiniatureMarket, readPowerA, readStoneAge } from '../../../tools/stock-check/lib.mjs';

/** Pieces of the stores' real pages, read 2026-12-31. */
describe('the evening check reads Gaming’s stores', () => {
  it('has the page of every product, at a store it reads', () => {
    const pages = JSON.parse(readFileSync(new URL('../../../tools/stock-check/gaming-pages.json', import.meta.url), 'utf8')) as Record<string, { url: string }>;
    expect(Object.keys(pages).sort()).toEqual(Object.keys(catalog.products).sort());
    const check = readFileSync(new URL('../../../tools/stock-check/check.mjs', import.meta.url), 'utf8');
    for (const store of new Set(Object.values(catalog.products).map((p) => p.retailer))) expect(check).toMatch(new RegExp(`^  ${store}: (page|fromLd)`, 'm'));
    for (const { url } of Object.values(pages)) expect(url).toMatch(/^https:\/\//);
  });

  it('PowerA: sold out is the button on show, not the "in_stock" every page gets wrong', () => {
    const at = (cls: string) => `"brand_name": "PowerA", "price": "31.99", "in_stock": "false" <button id="AddToCart" class="primary-btn"> <button id="OutOfStock" class="btn out-of-stock ${cls} pdp" disabled type="submit"> Out of Stock`;
    expect(readPowerA(at('hidden'))).toMatchObject({ status: 'ok', regularCents: 3199, inStock: true });
    expect(readPowerA(at(''))).toMatchObject({ inStock: false });
    expect(readPowerA('<p>maintenance</p>').status).toBe('error');
  });

  it('Miniature Market: its own tags', () => {
    const at = (word: string) => `<meta property="product:price:amount" content="48"/><meta itemprop="availability" content="https://schema.org/${word}">`;
    expect(readMiniatureMarket(at('InStock'))).toMatchObject({ regularCents: 4800, inStock: true });
    expect(readMiniatureMarket(at('OutOfStock'))).toMatchObject({ inStock: false });
    expect(readMiniatureMarket(at('PreOrder'))).toMatchObject({ inStock: false });
  });

  it('Electronic Express: online stock, not a branch’s shelf', () => {
    const at = (has: boolean) => `"skuDetails":{"hasStock":${has},"hasPrice":true,"onSale":true,"inventoryStatusLabel":"x","price":{"priceGroupId":"EE_PRICEGROUP","effectivePrice":"$64.99","listPrice":{"price":"$69.99"}}},"inventory":[{"inventoryStatusLabel":"In Stock"}]`;
    expect(readElectronicExpress(at(true))).toEqual({ status: 'ok', regularCents: 6999, currentCents: 6499, inStock: true });
    expect(readElectronicExpress(at(false))).toMatchObject({ inStock: false });
  });

  it('Stone Age Gamer: our colour’s stock, never another’s', () => {
    const one = (inStock: boolean) => `<meta property="product:price:amount" content="99.99" />"in_stock_attributes":[],"stock":null,"instock":${inStock},"purchasable":true`;
    expect(readStoneAge(one(true), null)).toMatchObject({ regularCents: 9999, inStock: true });
    expect(readStoneAge(one(false), null)).toMatchObject({ inStock: false });
    const colours = `<meta property="product:price:amount" content="129.99" />"in_stock_attributes":[10714,10715],"instock":true,"purchasable":true
      <label data-product-attribute-value="10713"><span title="Prime"></span></label><label data-product-attribute-value="10714"><span title="Crimson"></span></label>`;
    expect(readStoneAge(colours, 'Crimson')).toMatchObject({ regularCents: 12999, inStock: true });
    expect(readStoneAge(colours, 'Prime')).toMatchObject({ inStock: false });
    expect(readStoneAge(colours, 'Gold').status).toBe('notfound');
    expect(readStoneAge(colours, null).status).toBe('error');
  });

  it('Colamco: its tag has no quotes', () => {
    const html = '<script type=application/ld+json>{"@type":"BreadcrumbList"}</script><script type=application/ld+json>{"@context":"https://schema.org/","@type":"Product","offers":{"@type":"Offer","price":"52.91","availability":"https://schema.org/InStock"}}</script>';
    expect(readLd(ldBlocks(html))).toMatchObject({ regularCents: 5291, inStock: true });
    expect(ldBlocks('<script type="application/ld+json">{}</script>')).toEqual(['{}']);
  });
});
