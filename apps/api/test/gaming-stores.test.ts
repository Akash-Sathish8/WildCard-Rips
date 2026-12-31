import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import catalog from '../../../packages/categories/gaming/data/catalog.json' with { type: 'json' };
import { ldBlocks, readElectronicExpress, readExact, readLd, readMiniatureMarket, readPowerA, readStoneAge } from '../../../tools/stock-check/lib.mjs';

/** Pieces of the stores' real pages, read 2026-12-31. */
describe('the evening check reads Gaming’s stores', () => {
  it('has the page of every product, at a store it reads', () => {
    const pages = JSON.parse(readFileSync(new URL('../../../tools/stock-check/gaming-pages.json', import.meta.url), 'utf8')) as Record<string, { url: string }>;
    expect(Object.keys(pages).sort()).toEqual(Object.keys(catalog.products).sort());
    const check = readFileSync(new URL('../../../tools/stock-check/check.mjs', import.meta.url), 'utf8');
    for (const store of new Set(Object.values(catalog.products).map((p) => p.retailer))) expect(check).toMatch(new RegExp(`^  ${store}: (page|fromLd)`, 'm'));
    for (const { url } of Object.values(pages)) expect(url).toMatch(/^https:\/\//);
  });

  it('PowerA: in stock is a working "Add to Cart" and a hidden "Out of Stock", not the "in_stock" every page gets wrong', () => {
    const at = ({ buy = '<button id="AddToCart" class="primary-btn add-to-cart product-detail-add-to-cart " type="submit">', soldOut = 'hidden', price = '<span class="original">$31.99</span>' } = {}) =>
      `<div class="price " data-gtm-product-price="31.99"> ${price} </div> ${buy} <button id="OutOfStock" class="btn out-of-stock ${soldOut} pdp" disabled type="submit"> Out of Stock </button> "price": "31.99", "in_stock": "false"`;
    expect(readPowerA(at())).toMatchObject({ status: 'ok', regularCents: 3199, currentCents: 3199, inStock: true });
    expect(readPowerA(at({ soldOut: '' }))).toMatchObject({ inStock: false });
    expect(readPowerA(at({ soldOut: 'visually-hidden' }))).toMatchObject({ inStock: false });
    expect(readPowerA(at({ buy: '' }))).toMatchObject({ inStock: false });
    expect(readPowerA(at({ buy: '<button id="AddToCart" class="primary-btn" type="submit" disabled>' }))).toMatchObject({ inStock: false });
    expect(readPowerA(at({ buy: '<button id="AddToCart" class="primary-btn hidden" type="submit">' }))).toMatchObject({ inStock: false });
    expect(readPowerA(at({ price: '<span class="original">$39.99</span> <span class="sale">$31.99</span>' }))).toMatchObject({ regularCents: 3999, currentCents: 3199 });
    expect(readPowerA('<p>maintenance</p>').status).toBe('error');
  });

  it('Miniature Market: its own tags, for our product, and only the plain word', () => {
    const at = (word: string) => `<meta property="product:price:amount" content="48"/><meta itemprop="availability" content="https://schema.org/${word}"><span itemprop="sku"> 4D-40028 </span>`;
    expect(readMiniatureMarket(at('InStock'), '4D-40028')).toMatchObject({ regularCents: 4800, inStock: true });
    for (const word of ['OutOfStock', 'PreOrder', 'BackOrder', 'LimitedAvailability', '']) expect(readMiniatureMarket(at(word), '4D-40028'), word).toMatchObject({ inStock: false });
    expect(readMiniatureMarket(at('InStock'), '4D-40029').status).toBe('error');
  });

  it('Electronic Express: online stock we can buy now, not a branch’s shelf or a pre-order', () => {
    const at = (has: boolean, vo = '"inventoryStatusLabel":"In Stock","alwaysInStock":false,"storeOnly":true,"backorderable":false,"preOrderable":false,"stockAvailable":true') =>
      `"skuDetails":{"hasStock":${has},"hasPrice":true,"onSale":true,"inventoryStatusLabel":"x","price":{"priceGroupId":"EE_PRICEGROUP","effectivePrice":"$64.99","listPrice":{"price":"$69.99"}}},"inventory":[{"inventoryStatusLabel":"In Stock"}],"productInventoryVo":{${vo}}`;
    expect(readElectronicExpress(at(true))).toEqual({ status: 'ok', regularCents: 6999, currentCents: 6499, inStock: true });
    expect(readElectronicExpress(at(false))).toMatchObject({ inStock: false });
    expect(readElectronicExpress(at(true, '"inventoryStatusLabel":"In Stock","preOrderable":true,"stockAvailable":true'))).toMatchObject({ inStock: false });
    expect(readElectronicExpress(at(true, '"inventoryStatusLabel":"Backorder","preOrderable":false,"stockAvailable":true'))).toMatchObject({ inStock: false });
    expect(readElectronicExpress(at(true, ''))).toMatchObject({ inStock: false });
  });

  it('Stone Age Gamer: our colour’s stock, never another’s', () => {
    const one = (inStock: boolean, purchasable = true) => `<meta property="product:price:amount" content="99.99" />"in_stock_attributes":[],"stock":null,"instock":${inStock},"purchasable":${purchasable}`;
    expect(readStoneAge(one(true), null)).toMatchObject({ regularCents: 9999, inStock: true });
    expect(readStoneAge(one(false), null)).toMatchObject({ inStock: false });
    expect(readStoneAge(one(true, false), null)).toMatchObject({ inStock: false });
    const colours = (purchasable = true, disabled = '') => `<meta property="product:price:amount" content="129.99" />"available_variant_values":[10713,10714,10715],"in_stock_attributes":[10714,10715],"instock":true,"purchasable":${purchasable},"disabled_option_values":[${disabled}]
      <label data-product-attribute-value="10713"><span title="Prime"></span></label><label data-product-attribute-value="10714"><span title="Crimson"></span></label>`;
    expect(readStoneAge(colours(), 'Crimson')).toMatchObject({ regularCents: 12999, inStock: true });
    expect(readStoneAge(colours(), 'Prime')).toMatchObject({ inStock: false });
    expect(readStoneAge(colours(false), 'Crimson')).toMatchObject({ inStock: false });
    expect(readStoneAge(colours(true, '10714'), 'Crimson')).toMatchObject({ inStock: false });
    expect(readStoneAge(colours().replace('10713,10714,10715', '10713,10715'), 'Crimson')).toMatchObject({ inStock: false });
    expect(readStoneAge(colours().replace('"in_stock_attributes":[10714,10715],', ''), 'Crimson')).toMatchObject({ inStock: false });
    // Pages that don't list which can be bought.
    expect(readStoneAge(colours().replace('"available_variant_values":[10713,10714,10715],', ''), 'Crimson')).toMatchObject({ inStock: true });
    expect(readStoneAge(colours(), 'Gold').status).toBe('notfound');
    expect(readStoneAge(colours(), null).status).toBe('error');
    // Its choices gone from the page: not "one thing only".
    expect(readStoneAge(one(true), 'Crimson').status).toBe('notfound');
  });

  const block = (o: object, tag = '"application/ld+json"') => `<script type=${tag}>${JSON.stringify({ '@context': 'https://schema.org/', '@type': 'Product', ...o })}</script>`;
  const offer = { '@type': 'Offer', price: '52.91', availability: 'https://schema.org/InStock' };

  it('the others: only the offer for exactly our SKU, or our address where the store gives none', () => {
    const url = 'https://hyte.com/store/hg10/hs-hyte-001';
    expect(readExact(ldBlocks(block({ sku: 'A1', offers: offer })), { sku: 'A1', url })).toMatchObject({ regularCents: 5291, inStock: true });
    expect(readExact(ldBlocks(block({ sku: 'B2', offers: offer })), { sku: 'A1', url }).status).toBe('error');
    expect(readExact(ldBlocks(block({ offers: offer })), { sku: 'A1', url }).status).toBe('error');
    expect(readExact(ldBlocks(block({ offers: { ...offer, url } })), { url })).toMatchObject({ inStock: true });
    expect(readExact(ldBlocks(block({ offers: { ...offer, url: `${url}2` } })), { url }).status).toBe('error');
    for (const word of ['BackOrder', 'PreOrder', 'LimitedAvailability', 'OutOfStock']) expect(readExact(ldBlocks(block({ sku: 'A1', offers: { ...offer, availability: word } })), { sku: 'A1', url }), word).toMatchObject({ inStock: false });
  });

  it('every product of those stores has its SKU on file, or its own address', () => {
    const pages = JSON.parse(readFileSync(new URL('../../../tools/stock-check/gaming-pages.json', import.meta.url), 'utf8')) as Record<string, { sku?: string }>;
    const exact = new Set(['centralcomputer', 'colamco', 'steelseries', 'videogamesnewyork', 'retrofighters']);
    expect(Object.entries(catalog.products).filter(([key, p]) => exact.has(p.retailer) && !pages[key]!.sku).map(([key]) => key)).toEqual([]);
  });

  it('tags without quotes count for Colamco only: Apple and PGA TOUR Superstore are read as before', () => {
    const html = block({ sku: '1', offers: { ...offer, price: '10.00' } }, 'application/ld+json') + block({ sku: '1', offers: { ...offer, price: '50.00' } });
    expect(readLd(ldBlocks(html))).toMatchObject({ regularCents: 5000 });
    expect(ldBlocks(html, true)).toHaveLength(2);
    const check = readFileSync(new URL('../../../tools/stock-check/check.mjs', import.meta.url), 'utf8');
    expect(check.match(/ldBlocks\([^)]*, true\)/g)).toHaveLength(1);
  });

  it('has no loose lithium battery among its prizes', () => {
    expect(Object.values(catalog.products).filter((p) => /\bbatter(y|ies)\b|power bank/i.test(p.product)).map((p) => p.product)).toEqual([]);
  });
});
