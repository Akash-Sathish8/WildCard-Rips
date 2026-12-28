/**
 * OWNER: profile (fairness). Port of apps/ios/Rip/Features/Fairness/PullFairnessSheet.swift: the
 * checks for one pull (three for the draw, two more on pulls that recorded the award and odds shown), verified in the browser with @rip/fairness once the seed is revealed,
 * plus the raw proof values (wrapped every 32 characters, with copy buttons).
 *
 * Pull lists (the Collection) come without the pool, and a seed revealed after the list was loaded
 * isn't on it either, so the sheet fetches the single pull (GET /pulls/:id) when either is missing
 * and shows "Checking…" until it has it. A pool that still isn't there is "not checked", never failed.
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { PullView } from '../../api/types';
import { GlassButton, Sheet, SheetBar } from '../../design/components';
import { LockIcon } from '../profile/icons';
import { ListSection } from '../profile/ui';
import { ProofRow, VerifyRow, useVerification } from './ProofRow';
import './fairness.css';
import { VOLATILITY_LABEL } from '../../lib/volatility';

export interface PullFairnessSheetProps {
  pull: PullView;
  open: boolean;
  onClose: () => void;
  /** Once it has finished animating away. */
  onExited?: () => void;
  /** The rip stage is always dark. */
  onStage?: boolean;
}

export function PullFairnessSheet({ pull, open, onClose, onExited, onStage }: PullFairnessSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} onExited={onExited} label="Pull proof" detent="medium" glass grabber dark={onStage} className="pf-sheet">
      <SheetBar title="Pull proof" trailing={<GlassButton onClick={onClose}>Done</GlassButton>} />
      <PullProof pull={pull} />
    </Sheet>
  );
}

/**
 * The pull with its pool and the seed as it is now. Fetched once each time the sheet opens (the
 * sheet mounts this on open), only when the pull in hand lacks either.
 */
function useProofPull(pull: PullView): { pull: PullView; loading: boolean; failed: boolean; retry: () => void } {
  const needsFetch = !pull.fairness.poolSnapshot || !pull.fairness.serverSeed;
  const [fresh, setFresh] = useState<PullView | null>(null);
  const [state, setState] = useState<'loading' | 'done' | 'failed'>(needsFetch ? 'loading' : 'done');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!needsFetch) return;
    let live = true;
    setState('loading');
    api.pull(pull.id).then(
      (p) => {
        if (!live) return;
        setFresh(p);
        setState('done');
      },
      () => live && setState('failed'),
    );
    return () => {
      live = false;
    };
  }, [pull.id, needsFetch, attempt]);
  return {
    pull: fresh?.id === pull.id ? fresh : pull,
    loading: needsFetch && state === 'loading',
    failed: state === 'failed',
    retry: () => setAttempt((a) => a + 1),
  };
}

function CheckingRow() {
  return (
    <div className="ls-row verify-row" aria-busy="true">
      <span className="ls-icon">
        <span className="spinner pf-spinner" />
      </span>
      <span className="verify-text">Checking…</span>
    </div>
  );
}

function PullProof({ pull: given }: { pull: PullView }) {
  const { pull, loading, failed, retry } = useProofPull(given);
  const f = pull.fairness;
  const report = useVerification(f);
  let verification;
  if (loading) verification = <CheckingRow />;
  else if (!f.serverSeed && failed)
    // The pull in hand may predate a rotate (on another device too): don't claim the seed is
    // still active when we couldn't load the pull to find out.
    verification = (
      <div className="ls-row no-icon verify-row pf-incomplete" role="status">
        <span className="verify-text">Couldn&apos;t load this pull to check it.</span>
        <button type="button" className="pf-retry" onClick={retry}>
          Try again
        </button>
      </div>
    );
  else if (!f.serverSeed)
    verification = (
      <div className="ls-row verify-row">
        <span className="ls-icon pf-lock">
          <LockIcon size={20} strokeWidth={1.3} />
        </span>
        <span className="verify-text">Start a new seed in Profile &gt; Provable Odds to check this pull.</span>
      </div>
    );
  else if (!report) verification = <CheckingRow />;
  else
    verification = (
      <>
        <VerifyRow ok={report.commitmentMatches} text="Seed matches the hash shown before purchase" />
        <VerifyRow ok={report.hmacMatches === null ? null : report.hmacMatches && report.rollMatches} text={`Draw recomputed: ${f.roll} of ${f.totalWeight}`} />
        <VerifyRow ok={report.winnerMatches} text={`This draw picks this item from ${f.poolSize} in the pool`} />
        {report.scope === 'award-and-odds' ? (
          <>
            <VerifyRow ok={report.awardMatches} text="The item you got is the product drawn" />
            <VerifyRow ok={report.oddsShownMatch} text={`Drawn from the odds shown for this pull${f.provenance ? ` (revision ${f.provenance.display.revision})` : ''}`} />
          </>
        ) : (
          <div className="ls-row no-icon verify-row pf-incomplete pf-scope" role="note">
            <span className="verify-text">Older pull: this proof covers the draw only. It did not record the item handed over or the odds shown.</span>
          </div>
        )}
        {report.status === 'incomplete' && (
          <div className="ls-row no-icon verify-row pf-incomplete" role="status">
            <span className="verify-text">{failed ? "Couldn't load this pull to re-run the draw." : "This pull's pool isn't loaded, so the draw wasn't re-run."}</span>
            <button type="button" className="pf-retry" onClick={retry}>
              Try again
            </button>
          </div>
        )}
      </>
    );
  return (
    <div className="pf-list">
      <ListSection header="Verification">{verification}</ListSection>

      <ListSection header="Proof">
        <ProofRow label="Locked seed (hash)" value={f.serverSeedHash} />
        {f.serverSeed && <ProofRow label="Server seed" value={f.serverSeed} />}
        <ProofRow label="Client seed" value={f.clientSeed} />
        <ProofRow label="Pull number (nonce)" value={String(f.nonce)} />
        <ProofRow label="HMAC-SHA256" value={f.hmacHex} />
        <ProofRow label="Draw" value={`${f.roll} mod ${f.totalWeight}`} />
        <ProofRow label="Odds" value={VOLATILITY_LABEL[pull.volatility ?? 'classic']} />
        {f.provenance && (
          <>
            <ProofRow label="Odds version" value={f.provenance.display.oddsVersion} />
            <ProofRow label="Drawn item" value={f.provenance.source.itemId} />
            <ProofRow label="Your item" value={f.provenance.award.itemId} />
            <ProofRow label="Product hash" value={f.provenance.award.product.hash} />
          </>
        )}
      </ListSection>

      <ListSection header="How it works">
        <p className="ls-row no-icon pf-explainer">
          We publish the server seed&apos;s hash before you buy. Your draw is HMAC-SHA256(server seed, &quot;client seed:nonce&quot;) mod the pool&apos;s total
          weight, which picks the item. Starting a new seed reveals this one so you can re-run the draw. New pulls also
          record the item you got and the odds version you were shown, and the check compares both. Older pulls prove the draw only.
        </p>
      </ListSection>
    </div>
  );
}
