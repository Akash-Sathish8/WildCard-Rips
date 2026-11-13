/**
 * OWNER: wallet. Port of DepositSheet (apps/ios/Rip/Features/Wallet/WalletView.swift): presets and a
 * custom amount, POST /wallet/deposit, then Coinflow's hosted checkout as a full-page redirect
 * (back at /wallet/return). Stub until the wallet port lands; the props are the contract.
 */
import type { Cents } from '../../lib/money';

export interface DepositSheetProps {
  open: boolean;
  onClose: () => void;
  /** "Pay $X and open": a fixed amount (no presets), with a note on how it's split. */
  fixedAmount?: Cents;
  note?: string;
  /** The deposit settled here (fake provider) with this new balance. */
  onPaid?: (balance: Cents) => void;
  /** Where /wallet/return should send the user after Coinflow, e.g. the pack page to resume "Pay and open". */
  resumeTo?: string;
}

export function DepositSheet(_props: DepositSheetProps) {
  return null;
}
