/**
 * OWNER: wallet (shipping). Port of apps/ios/Rip/Features/Onboarding/AddressStep.swift +
 * AddressSearch.swift: name, street, apt, city, state, ZIP, with Apple MapKit JS suggestions when
 * VITE_MAPKIT_TOKEN is set (a plain form otherwise). PUT /me/address. Used by the ship sheet and
 * Profile > Shipping address. Stub until the port lands; the props are the contract.
 */
import type { User } from '../../api/types';

export interface AddressFormProps {
  /** Ask for the recipient's name (shipping needs it). */
  askRecipient?: boolean;
  onSaved: (user: User) => void;
  onCancel?: () => void;
}

export function AddressForm(_props: AddressFormProps) {
  return null;
}
