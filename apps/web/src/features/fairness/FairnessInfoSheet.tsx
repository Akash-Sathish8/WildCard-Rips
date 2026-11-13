/**
 * OWNER: profile (fairness). Port of apps/ios/Rip/Features/Fairness/FairnessInfoSheet.swift: how
 * Provable Odds works in three steps, plus the current commitment. Opened from the pack page's
 * odds sheet and from How it works. Stub until the port lands; the props are the contract.
 */
import type { FairnessState } from '../../api/types';

export interface FairnessInfoSheetProps {
  open: boolean;
  onClose: () => void;
  /** The signed-in user's current seed commitment, if known. */
  fairness?: FairnessState | null;
}

export function FairnessInfoSheet(_props: FairnessInfoSheetProps) {
  return null;
}
