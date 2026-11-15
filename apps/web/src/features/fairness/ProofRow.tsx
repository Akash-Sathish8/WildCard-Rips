/**
 * ProofRow and VerifyRow from apps/ios/Rip/Features/Fairness/PullFairnessSheet.swift, plus the
 * in-browser check of a pull (apps/ios/Rip/Core/FairnessVerifier.swift → @rip/fairness).
 */
import type { PullReport } from '@rip/fairness';
import { useEffect, useRef, useState } from 'react';
import type { FairnessProof } from '../../api/types';
import { CheckCircleFillIcon, CheckmarkIcon, CopyIcon, MinusCircleFillIcon, XOctagonFillIcon } from '../profile/icons';
import './fairness.css';
import { proofLines, verifyProof } from './verify';

/** A label and a cryptographic value; values longer than 12 characters get a copy button that copies the exact string. */
export function ProofRow({ label, value, className }: { label: string; value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1400);
  }

  const copyable = value.length > 12;
  const lines = proofLines(value);
  return (
    <div className={`prf-row ${copyable ? 'copyable' : ''} ${className ?? ''}`}>
      <div className="prf-head">
        <span className="prf-label">{label}</span>
        {copyable && (
          <button type="button" className={`prf-copy ${copied ? 'copied' : ''}`} onClick={() => void copy()} aria-label={copied ? 'Copied' : `Copy ${label}`}>
            {copied ? <CheckmarkIcon width={12} height={12} /> : <CopyIcon />}
          </button>
        )}
      </div>
      <div className="prf-value">
        {lines.length === 1 ? (
          <span className="prf-line">{value}</span>
        ) : (
          <>
            {/* Screen readers get the whole value once; the 32-character lines are for the eye. */}
            <span className="visually-hidden">{value}</span>
            {lines.map((line, i) => (
              <span key={i} className="prf-line" aria-hidden="true">
                {line}
              </span>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A check that passed (green tick) or failed (red octagon). `null`: it couldn't run because the data
 * isn't loaded (grey dash), which is never shown as a failure.
 */
export function VerifyRow({ ok, text }: { ok: boolean | null; text: string }) {
  const tone = ok === null ? 'unknown' : ok ? 'ok' : 'bad';
  return (
    <div className="ls-row verify-row">
      <span className={`ls-icon verify-icon ${tone}`}>
        {ok === null ? <MinusCircleFillIcon size={19} /> : ok ? <CheckCircleFillIcon size={19} /> : <XOctagonFillIcon size={19} />}
      </span>
      <span className="verify-text">
        <span className="visually-hidden">{ok === null ? 'Not checked: ' : ok ? 'Passed: ' : 'Failed: '}</span>
        {text}
      </span>
    </div>
  );
}

/**
 * `undefined` while checking, `null` when the seed isn't revealed yet. The report is for this exact
 * proof: a new one (the full pull arriving) reads `undefined` until it has been checked, so the
 * previous proof's result never shows for it.
 */
export function useVerification(proof: FairnessProof): PullReport | null | undefined {
  const [result, setResult] = useState<{ proof: FairnessProof; report: PullReport | null } | null>(null);
  useEffect(() => {
    let live = true;
    verifyProof(proof).then(
      (report) => live && setResult({ proof, report }),
      () => live && setResult({ proof, report: null }),
    );
    return () => {
      live = false;
    };
  }, [proof]);
  return result?.proof === proof ? result.report : undefined;
}
