/**
 * OWNER: wallet (shipping). Port of ShipSheet (apps/ios/Rip/Features/Shipping/ShippingGate.swift):
 * ship-to address with Change, fee (Free / $9.99), "Ship it"; ADDRESS_REQUIRED opens the address
 * form; SHIP_REGION_BLOCKED explains ground-only. Stub until the port lands; the props are the contract.
 */
import type { PullView, Shipment } from '../../api/types';
import type { Cents } from '../../lib/money';

export interface ShipSheetProps {
  pull: PullView;
  open: boolean;
  onClose: () => void;
  onShipped?: (result: { shipment: Shipment; pull: PullView; balance: Cents }) => void;
}

export function ShipSheet(_props: ShipSheetProps) {
  return null;
}
