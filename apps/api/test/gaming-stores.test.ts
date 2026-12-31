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
    // Hidden by the plain attribute, and not by a word that only looks like it.
    expect(readPowerA(at({ buy: '<button id="AddToCart" class="primary-btn" hidden type="submit">' }))).toMatchObject({ inStock: false });
    expect(readPowerA(at({ buy: '<button id="AddToCart" class="primary-btn" aria-hidden="false" title="not hidden at all" type="submit">' }))).toMatchObject({ inStock: true });
    expect(readPowerA(at({ price: '<span class="original">$39.99</span> <span class="sale">$31.99</span>' }))).toMatchObject({ regularCents: 3999, currentCents: 3199 });
    expect(readPowerA('<p>maintenance</p>').status).toBe('error');
  });

  it('Miniature Market: its own tags, for our product, and only the plain word', () => {
    const at = (word: string) => `<meta property="product:price:amount" content="48"/><meta itemprop="availability" content="https://schema.org/${word}"><span itemprop="sku"> 4D-40028 </span>`;
    expect(readMiniatureMarket(at('InStock'), '4D-40028')).toMatchObject({ regularCents: 4800, inStock: true });
    for (const word of ['OutOfStock', 'PreOrder', 'BackOrder', 'LimitedAvailability', '']) expect(readMiniatureMarket(at(word), '4D-40028'), word).toMatchObject({ inStock: false });
    // Another product's page now: ours is gone. One that doesn't say whose it is can't be read.
    expect(readMiniatureMarket(at('InStock'), '4D-40029').status).toBe('notfound');
    expect(readMiniatureMarket(at('InStock').replace('itemprop="sku"', ''), '4D-40028').status).toBe('error');
  });

  it('Electronic Express: our colour, never the first on its page, and only one it ships', () => {
    const colour = (id: string, { has = true, price = '64.99', list = price, label = 'In Stock', ships = 'In Stock \\u0026 Ready to Ship', pre = false }: { has?: boolean; price?: string; list?: string; label?: string; ships?: string; pre?: boolean } = {}) =>
      `"skuId":"${id}","displayName":"x","skuDetails":{"hasStock":${has},"hasPrice":true,"onSale":true,"inventoryStatusLabel":"${label}","price":{"priceGroupId":"EE_PRICEGROUP","effectivePrice":"$${price}","listPrice":{"price":"$${list}"}}},"inventory":[{"inventoryStatusLabel":"In Stock","preOrderEnabled":${pre},"storePickUp":true}],"customAttributes":{"shipStatusZone1":"Available for Local TN \\u0026 AL Delivery","shipStatusZone2":"${ships}"}`;
    const page = (ours: Parameters<typeof colour>[1] = {}) =>
      `{"skus":{${colour('1', { price: '59.99' })},${colour('2', ours)},${colour('3', { has: false, label: 'Out Of Stock', ships: 'Out of Stock' })}},"productInventoryVo":{"inventoryStatusLabel":"In Stock"}}`;
    expect(readElectronicExpress(page({ price: '69.99', list: '74.99' }), '2')).toEqual({ status: 'ok', regularCents: 7499, currentCents: 6999, inStock: true });
    expect(readElectronicExpress(page(), '3')).toMatchObject({ status: 'ok', inStock: false });
    expect(readElectronicExpress(page({ has: false }), '2')).toMatchObject({ inStock: false });
    expect(readElectronicExpress(page({ label: 'Backorder' }), '2')).toMatchObject({ inStock: false });
    expect(readElectronicExpress(page({ pre: true }), '2')).toMatchObject({ inStock: false });
    expect(readElectronicExpress(page().replace('"productInventoryVo":{', '"productInventoryVo":{"preOrderable":true,'), '2')).toMatchObject({ inStock: false });
    expect(readElectronicExpress(page().replace('"productInventoryVo":{', '"productInventoryVo":{"preOrderable":false,'), '2')).toMatchObject({ inStock: true });
    // For pickup alone, or later: not shipped to us now.
    for (const ships of ['Out of Stock', 'On Order, Coming Soon', 'In Store, More on Way', 'Ships in 3-5 days', 'NA', '']) expect(readElectronicExpress(page({ ships }), '2'), ships).toMatchObject({ inStock: false });
    expect(readElectronicExpress(page(), '4').status).toBe('notfound');
    expect(readElectronicExpress(page(), undefined).status).not.toBe('ok');
    expect(readElectronicExpress('<p>maintenance</p>', '2').status).toBe('error');
    const pages = JSON.parse(readFileSync(new URL('../../../tools/stock-check/gaming-pages.json', import.meta.url), 'utf8')) as Record<string, { url: string }>;
    for (const [key, p] of Object.entries(catalog.products)) if (p.retailer === 'electronicexpress') expect(pages[key]!.url).toMatch(/\/catalog\/\d+/);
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
    for (const ids of [' 10713, 10714 ', '\n10714\n', '"10713", "10714"']) expect(readStoneAge(colours(true, ids), 'Crimson'), ids).toMatchObject({ inStock: false });
    expect(readStoneAge(colours().replace('[10714,10715]', '[ 10714, 10715 ]'), 'Crimson')).toMatchObject({ inStock: true });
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
    expect(readExact(ldBlocks(block({ sku: 'B2', offers: offer })), { sku: 'A1', url }).status).toBe('notfound');
    expect(readExact([], { sku: 'A1', url }).status).toBe('error');
    expect(readExact(ldBlocks(block({ offers: offer })), { sku: 'A1', url }).status).toBe('error');
    expect(readExact(ldBlocks(block({ offers: { ...offer, url } })), { url })).toMatchObject({ inStock: true });
    expect(readExact(ldBlocks(block({ offers: { ...offer, url: `${url}2` } })), { url }).status).toBe('notfound');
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

  it('has no loose lithium battery among its prizes, nor one in the box of a charger', () => {
    const out = /\bbatter(y|ies)\b|power bank|charging (station|stand) for (xbox|meta quest)|play & charge/i;
    expect(Object.values(catalog.products).filter((p) => out.test(p.product)).map((p) => p.product)).toEqual([]);
  });
});
