import { describe, expect, it } from 'vitest';
import { FREE_SHIPPING_OVER_CENTS, SHIPPING_FEE_CENTS, shippingFeeFor } from '../src/shipping/shipments';

describe('shipping fee', () => {
  it('is free only on bottles worth over $100', () => {
    expect(FREE_SHIPPING_OVER_CENTS).toBe(10_000n);
    expect(shippingFeeFor(10_001n)).toBe(0n);
    expect(shippingFeeFor(10_000n)).toBe(SHIPPING_FEE_CENTS);
    expect(shippingFeeFor(500n)).toBe(SHIPPING_FEE_CENTS);
  });
});
