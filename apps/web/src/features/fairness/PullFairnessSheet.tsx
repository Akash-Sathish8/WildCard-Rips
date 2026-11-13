/**
 * OWNER: profile (fairness). Port of apps/ios/Rip/Features/Fairness/PullFairnessSheet.swift: the
 * three checks for one pull, verified in the browser with @rip/fairness once the seed is revealed,
 * plus the raw proof values (wrapped every 32 characters, with copy buttons). Stub until the port lands.
 */
import type { PullView } from '../../api/types';

export interface PullFairnessSheetProps {
  pull: PullView;
  open: boolean;
  onClose: () => void;
  /** The rip stage is always dark. */
  onStage?: boolean;
}

export function PullFairnessSheet(_props: PullFairnessSheetProps) {
  return null;
}
