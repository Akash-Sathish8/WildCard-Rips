/**
 * OWNER: rip. Port of apps/ios/Rip/Features/Rip/RipView.swift + RipModel.swift + the vault
 * (Features/Vault): full-screen, always-dark stage. Buys the pack on open (idempotency key reused
 * across retries until a definite refusal), plays the vault opening, then the decision panel
 * (Sell / Keep / Ship), then Done or "Open another". Stub until the port lands; the props are the contract.
 */
import type { PackSummary } from '../../api/types';

export interface RipStageProps {
  pack: PackSummary;
  /** Closed (Done, Close, or after an error). The pack page refreshes the balance. */
  onClose: () => void;
  /** INSUFFICIENT_FUNDS: the pack page opens Add funds. */
  onNeedFunds?: () => void;
}

export function RipStage(_props: RipStageProps) {
  return null;
}
