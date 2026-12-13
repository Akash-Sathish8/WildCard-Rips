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
    expect(shipments.shipmentEmail(row, 'Mugler Alien Hypersense EDP 90 ml', 18_500n).split('\n')).toEqual([
      'Buy this bottle:',
      'Mugler Alien Hypersense EDP 90 ml',
      'Search: https://www.fragrancenet.com/search?q=Mugler%20Alien%20Hypersense%20EDP%2090%20ml',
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
});
