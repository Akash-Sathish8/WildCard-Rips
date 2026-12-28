/**
 * OWNER: profile (fairness). Port of apps/ios/Rip/Features/Fairness/FairnessInfoSheet.swift: how
 * Provable Odds works in three steps, plus the current commitment. Opened from the pack page's
 * odds sheet and from How it works; "Verify past pulls" goes to Profile > Provable Odds.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import type { FairnessState } from '../../api/types';
import { useApp } from '../../app/model';
import { useGateReturn, useRequireAccount } from '../auth/AccountGate';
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
  ['Locked before you pay', 'We show you a digital fingerprint (hash) of our secret seed before you pay.'],
  ['How the item is chosen', 'We combine our seed, a seed your device picks, and the pull number to select an item.'],
  ['Re-run a past pull', 'Start a new seed in Profile to reveal the old one and re-run your draws. The check does not yet compare them with the odds shown on the pack.'],
] as const;

export function FairnessInfoSheet({ open, onClose, fairness }: FairnessInfoSheetProps) {
  const navigate = useNavigate();
  // The next nonce moves with every pull, and a rotate on another device changes the commitment:
  // reload them when the sheet opens rather than show the ones from launch.
  const { refresh, phase } = useApp();
  const signedIn = !!fairness;
  const requireAccount = useRequireAccount();
  useGateReturn('verify', () => requireAccount(() => void navigate('/profile/fairness'), 'verify'));
  // Past pulls are a player's own: signed out, the button says it needs an account and asks for one
  // here, then goes on (12 Dec 2026 user test, desktop-10: it went to a bare "Sign in" page).
  useEffect(() => {
    if (open && signedIn) void refresh();
  }, [open, signedIn, refresh]);
  return (
    <Sheet open={open} onClose={onClose} label="Provable Odds" detent="medium" grabber className="fi-sheet">
      <SheetBar title="Provable Odds" trailing={<GlassButton onClick={onClose}>Done</GlassButton>} />
      <div className="fi-body">
        <div className="fi-intro">
          <ShieldCheckIcon size={28} className="fi-shield" />
          <p className="fi-lede">You can re-run how each item was selected.</p>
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
            <ProofRow className="bare" label="Server seed hash" value={fairness.serverSeedHash} />
            <Hairline />
            <div className="fi-commit-pair">
              <ProofRow
                className="bare"
                label={fairness.clientSeedSource === 'server' ? 'Client seed (server stand-in)' : 'Client seed'}
                value={fairness.clientSeed}
              />
              <ProofRow className="bare" label="Next pull number" value={String(fairness.nextNonce)} />
            </div>
          </div>
        )}

        <SecondaryButton
          type="button"
          onClick={() => {
            onClose();
            if (phase === 'signedOut') requireAccount(() => void navigate('/profile/fairness'), 'verify');
            else void navigate('/profile/fairness');
          }}
        >
          {phase === 'signedOut' ? 'Sign in to verify' : 'Verify past pulls'}
        </SecondaryButton>
      </div>
    </Sheet>
  );
}
