import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { inStock, leftOut, readRows } from '../../../../tools/catalog/gaming-packs';

// The research reader's own rules (tools/catalog/gaming-research/page_rules.py), in Python.
it('the research reader takes the price before "(You save" and only the product\'s own stock flag', () => {
  const script = fileURLToPath(new URL('../../../../tools/catalog/gaming-research/page_rules_test.py', import.meta.url));
  expect(() => execFileSync('python3', [script], { stdio: 'pipe' })).not.toThrow();
});

const HEAD = 'key,store,name,brand,type,platform,upc_or_model,url,condition,regular_price_usd,current_price_usd,stock_text_seen,shipping_usd,sold_by,checked_utc,video,price_text_seen';
const row = (store: string, stock: string, priceText = '$14.99') =>
  readRows([HEAD, ['g-x', store, 'Made-up stand', 'Brand', 'Accessory', '', 'M-1', 'https://example.com/x', 'New', '14.99', '14.99', stock, '5.99', '', '2026-12-30T05:00:00Z', 'yes', priceText].join(',')].join('\n'))[0]!;

it('the --write check counts only the own stock flag on BigCommerce stores, never strip text', () => {
  expect(inStock(row('Stone Age Gamer', 'InStock'))).toBe(true);
  expect(leftOut(row('Stone Age Gamer', 'in stock Add to Cart Add to Cart'))).toBe("not in stock: the page's own stock flag isn't recorded");
  expect(leftOut(row('Stone Age Gamer', 'OutOfStock'))).toBe('not in stock');
  expect(inStock(row('PowerA', 'InStock'))).toBe(true);
  expect(leftOut(row('PowerA', 'item(s) are backordered. Expected in stock 02/05/2027'))).toBe('not in stock');
  expect(leftOut(row('PowerA', 'BackOrder'))).toBe('not in stock');
});

it('the --write check keeps a row out whose recorded price text says "(You save"', () => {
  expect(leftOut(row('Stone Age Gamer', 'InStock', '$5.99 $4.49 (You save $1.50)'))).toBe('on sale (the owner has not agreed to sale items)');
  expect(leftOut(row('Stone Age Gamer', 'InStock'))).toBeNull();
});
