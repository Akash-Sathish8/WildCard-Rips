/**
 * OWNER: profile (fairness). Port of apps/ios/Rip/Features/Fairness/PullFairnessSheet.swift: the
 * three checks for one pull, verified in the browser with @rip/fairness once the seed is revealed,
 * plus the raw proof values (wrapped every 32 characters, with copy buttons).
 */
import type { PullView } from '../../api/types';
import { Sheet } from '../../design/components';
import { LockIcon } from '../profile/icons';
import { ListSection } from '../profile/ui';
import { ProofRow, VerifyRow, useVerification } from './ProofRow';
import './fairness.css';

export interface PullFairnessSheetProps {
  pull: PullView;
  open: boolean;
  onClose: () => void;
  /** The rip stage is always dark. */
  onStage?: boolean;
}

export function PullFairnessSheet({ pull, open, onClose, onStage }: PullFairnessSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} label="Provable Odds">
      <div className={`pf-sheet detent-medium ${onStage ? 'on-stage' : ''}`}>
        <SheetBar title="Provable Odds" onDone={onClose} />
        <PullProof pull={pull} />
      </div>
    </Sheet>
  );
}

/** A sheet's navigation bar: grabber, inline title, glass Done button. */
export function SheetBar({ title, onDone }: { title?: string; onDone: () => void }) {
  return (
    <div className="pf-bar">
      <span className="pf-grabber" aria-hidden="true" />
      {title ? <h2 className="pf-title">{title}</h2> : <span />}
      <button type="button" className="pf-done" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function PullProof({ pull }: { pull: PullView }) {
  const f = pull.fairness;
  const report = useVerification(f);
  return (
    <div className="pf-list">
      <ListSection header="Verification">
        {f.serverSeed ? (
          report ? (
            <>
              <VerifyRow ok={report.commitmentMatches} text="Seed matches the hash shown before purchase" />
              <VerifyRow ok={report.hmacMatches && report.rollMatches} text={`Roll recomputed: ${f.roll} of ${f.totalWeight}`} />
              <VerifyRow ok={report.winnerMatches} text={`Roll picks this item from ${f.poolSize} in the pool`} />
            </>
          ) : (
            <div className="ls-row verify-row" aria-busy="true">
              <span className="ls-icon">
                <span className="spinner pf-spinner" />
              </span>
              <span className="verify-text">Checking…</span>
            </div>
          )
        ) : (
          <div className="ls-row verify-row">
            <span className="ls-icon pf-lock">
              <LockIcon size={20} strokeWidth={1.3} />
            </span>
            <span className="verify-text">Rotate your seed in Profile &gt; Provable Odds to check this pull.</span>
          </div>
        )}
      </ListSection>

      <ListSection header="Proof">
        <ProofRow label="Server seed hash" value={f.serverSeedHash} />
        {f.serverSeed && <ProofRow label="Server seed" value={f.serverSeed} />}
        <ProofRow label="Client seed" value={f.clientSeed} />
        <ProofRow label="Nonce" value={String(f.nonce)} />
        <ProofRow label="HMAC-SHA256" value={f.hmacHex} />
        <ProofRow label="Roll" value={`${f.roll} mod ${f.totalWeight}`} />
      </ListSection>

      <ListSection header="How it works">
        <p className="ls-row no-icon pf-explainer">
          We publish the server seed&apos;s hash before you buy. Your roll is HMAC-SHA256(server seed, &quot;client seed:nonce&quot;) mod the pool&apos;s total
          weight, which picks the item. Rotating reveals the seed so you can confirm the result.
        </p>
      </ListSection>
    </div>
  );
}
