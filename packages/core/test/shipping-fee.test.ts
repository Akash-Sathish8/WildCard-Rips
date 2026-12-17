import { describe, expect, it } from 'vitest';
import * as shipments from '../src/shipping/shipments';

describe('shipping fee', () => {
  it('is $9.99 on every shipment: nothing ships free', () => {
    expect(shipments.SHIPPING_FEE_CENTS).toBe(999n);
    expect(Object.keys(shipments)).not.toContain('FREE_SHIPPING_OVER_CENTS');
  });
});

describe('the ship email', () => {
  const row = {
    id: 'ship-1', feeCents: 999n, recipientName: 'Pat Doe', line1: '100 E Franklin St', line2: 'Apt 2',
    city: 'Chapel Hill', region: 'NC', postalCode: '27514',
  } as Parameters<typeof shipments.shipmentEmail>[0];

  it('says what to buy, where it goes and how to add the tracking', () => {
    const url = 'https://www.lego.com/en-us/search?q=42210';
    expect(shipments.shipmentEmail(row, 'LEGO Nissan Skyline', 18_500n, { store: 'LEGO', itemNumber: '42210', url, spec: null }).split('\n')).toEqual([
      'Buy this item:',
      'LEGO Nissan Skyline',
      'LEGO, item 42210',
      url,
      'Worth $185.00. The player paid $9.99 shipping.',
      '',
      'Ship it to:',
      'Pat Doe',
      '100 E Franklin St',
      'Apt 2',
      'Chapel Hill, NC 27514',
      '',
      'When it ships, add the tracking:',
      'ops ship:mark ship-1 <carrier> <tracking number>',
    ]);
  });

  it('says which version to order when the title does not, and never names a store it does not know', () => {
    expect(shipments.shipmentEmail(row, 'Bettinardi BB1 Putter', null, { store: 'PGA TOUR Superstore', itemNumber: '2000000062265', url: null, spec: 'Right-handed · 34 in' }).split('\n').slice(0, 5)).toEqual([
      'Buy this item:',
      'Bettinardi BB1 Putter',
      'Right-handed · 34 in',
      'PGA TOUR Superstore, item 2000000062265',
      '',
    ]);
    expect(shipments.shipmentEmail(row, 'Mystery', null, null).split('\n').slice(0, 4)).toEqual(['Buy this item:', 'Mystery', 'No store on file: look it up by name.', '']);
  });
});
