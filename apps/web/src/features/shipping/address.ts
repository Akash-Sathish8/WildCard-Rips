/** Address helpers (apps/ios/Rip/Core/Models.swift `ShippingAddress.oneLine`). */
import type { Address } from '../../api/types';

type AddressLines = Pick<Address, 'line1' | 'line2' | 'city' | 'region' | 'postalCode'>;

/** "100 E Franklin St, Apt 2, Chapel Hill, NC 27514" */
export function addressOneLine(a: AddressLines): string {
  return [a.line1, a.line2, `${a.city}, ${a.region} ${a.postalCode}`].filter((p): p is string => !!p).join(', ');
}
