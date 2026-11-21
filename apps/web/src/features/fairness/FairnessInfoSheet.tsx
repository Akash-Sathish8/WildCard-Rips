/**
 * OWNER: profile (fairness). Port of apps/ios/Rip/Features/Fairness/FairnessInfoSheet.swift: how
 * Provable Odds works in three steps, plus the current commitment. Opened from the pack page's
 * odds sheet and from How it works; "Verify past pulls" goes to Profile > Provable Odds.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import type { FairnessState } from '../../api/types';
import { useApp } from '../../app/model';
import { GlassButton, Hairline, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { ShieldCheckIcon } from '../profile/icons';
import { ProofRow } from './ProofRow';
import './fairness.css';

export interface FairnessInfoSheetProps {
  open: boolean;
  onClose: () => void;
  /** The signed-in user's current seed commitment, if known. Pass `app.fairness`: opening reloads it. */
  fairness?: FairnessState | null;
}

const STEPS = [
  ['Locked before you pay', "The odds you see and a secret seed are fixed before you pay. You get the seed's hash first."],
  ['Your seed counts too', 'Your seed is mixed in. Each pull keeps the odds it used, so you can check them.'],
  ['Check it any time', 'Rotate to reveal the old seed and re-check every past pull.'],
] as const;

export function FairnessInfoSheet({ open, onClose, fairness }: FairnessInfoSheetProps) {
  const navigate = useNavigate();
  // The next nonce moves with every pull, and a rotate on another device changes the commitment:
  // reload them when the sheet opens rather than show the ones from launch.
  const { refresh } = useApp();
  const signedIn = !!fairness;
  useEffect(() => {
    if (open && signedIn) void refresh();
  }, [open, signedIn, refresh]);
  return (
    <Sheet open={open} onClose={onClose} label="Provable Odds" detent="medium" grabber className="fi-sheet">
      <SheetBar trailing={<GlassButton onClick={onClose}>Done</GlassButton>} />
      <div className="fi-body">
        <div className="fi-intro">
          <ShieldCheckIcon size={28} className="fi-shield" />
          <h2 className="t-product-display fi-title">Provable Odds</h2>
          <p className="fi-lede">Odds and seed are locked before you pay. Check it yourself.</p>
        </div>

        <ol className="fi-steps">
          {STEPS.map(([title, body], i) => (
            <li key={title} className="fi-step">
              <span className="fi-step-n" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <p className="fi-step-title">{title}</p>
                <p className="fi-step-body">{body}</p>
              </div>
            </li>
          ))}
        </ol>

        {fairness && (
          <div className="card fi-commit">
            <ProofRow className="bare" label="Your next pull is committed to" value={fairness.serverSeedHash} />
            <Hairline />
            <div className="fi-commit-pair">
              <ProofRow className="bare" label="Client seed" value={fairness.clientSeed} />
              <ProofRow className="bare" label="Next nonce" value={String(fairness.nextNonce)} />
            </div>
          </div>
        )}

        <SecondaryButton
          type="button"
          onClick={() => {
            onClose();
            void navigate('/profile/fairness');
          }}
        >
          Verify past pulls
        </SecondaryButton>
      </div>
    </Sheet>
  );
}
