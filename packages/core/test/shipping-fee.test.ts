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
    const link = 'https://www.fragrancenet.com/search?search=480480';
    expect(shipments.shipmentEmail(row, 'Mugler Alien Hypersense EDP 90 ml', 18_500n, link).split('\n')).toEqual([
      'Buy this bottle:',
      'Mugler Alien Hypersense EDP 90 ml',
      link,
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

  it('falls back to a FragranceNet search by name when the item number is unknown', () => {
    expect(shipments.shipmentEmail(row, 'Dior Sauvage EDT 100 ml', null, null).split('\n').slice(0, 3)).toEqual([
      'Buy this bottle:',
      'Dior Sauvage EDT 100 ml',
      'Search FragranceNet: https://www.fragrancenet.com/search?search=Dior%20Sauvage%20EDT%20100%20ml',
    ]);
  });
});
