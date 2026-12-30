import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importPriceList, validUpc, type ImportConfig } from '../../../../tools/catalog/gaming-import';

const dir = new URL('../../../../tools/catalog/gaming-import/', import.meta.url);
const config = JSON.parse(readFileSync(new URL('sample-config.json', dir), 'utf8')) as ImportConfig;
const list = readFileSync(new URL('sample-price-list.csv', dir), 'utf8');
const today = new Date('2026-12-30T12:00:00Z');

describe('gaming-import (made-up distributor list)', () => {
  const { rows, rejected } = importPriceList(list, config, { today });
  const why = (sku: string) => rejected.find((r) => r.sku === sku)?.reasons ?? [];

  it('keeps new, in-stock, priced products and maps them to catalog rows', () => {
    expect(rows.map((r) => r.name)).toEqual(['Acme 7-Piece Polyhedral Dice Set, Teal', 'Acme Thumb Grips 4-Pack', 'Acme Mario Kart Steering Wheel', 'Acme Mechanical Keyboard']);
    expect(rows[0]).toMatchObject({ key: 'g-sampledist-000000000017', in_catalog: 'yes', condition: 'New', regular_price_usd: '5.99', modeled_cost_usd: '3.10', id_type: 'UPC', pools: 'g10', retailer_id: 'sampledist' });
    expect(rows[3]!.pools).toBe('g25|g75');
  });

  it('flags character goods and keeps them out of the default packs', () => {
    expect(rows[2]).toMatchObject({ character: 'yes', in_catalog: 'no' });
  });

  it('rejects every rule break with its reason', () => {
    expect(why('A102')).toEqual(['stock "0"']);
    expect(why('A103')).toEqual(['spare part or cable']);
    expect(why('A104')).toEqual(['duplicate UPC of line 2']);
    expect(why('A106')).toEqual(['condition Refurbished, not New', 'not new']);
    expect(why('A107')).toEqual(['no regular price (MSRP)']);
    expect(why('A108')).toEqual(['no valid UPC']);
    expect(why('A109')).toEqual(['price list older than 14 days']);
    expect(rejected).toHaveLength(7);
  });

  it('rejects a UPC already in the catalog, and fails on missing columns', () => {
    const known = importPriceList(list, config, { today, knownUpcs: new Set([rows[1]!.identifier]) });
    expect(known.rejected.find((r) => r.sku === 'A101')?.reasons).toEqual(['UPC already in the catalog']);
    expect(() => importPriceList('Item #,UPC\n1,2', config, { today })).toThrow(/lacks columns/);
  });

  it('checks UPC check digits', () => {
    expect(validUpc('012345678905')).toBe(true);
    expect(validUpc('012345678900')).toBe(false);
  });
});
