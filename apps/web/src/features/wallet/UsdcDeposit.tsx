/**
 * Add funds with USDC on Solana: the exact amount to send, Wildcard's Altitude address, and a live
 * status. The server credits the deposit once the transfer is final on-chain (usually under a
 * minute); this screen polls for it, and "I've sent it" asks the server to look right away.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { renderSVG } from 'uqr';
import { api } from '../../api/client';
import type { UsdcInstructions } from '../../api/types';
import { PrimaryButton } from '../../design/components';
import { cents, formatMoney, type Cents } from '../../lib/money';
import { isTrustedUsdcTarget } from '../../lib/usdc';

const POLL_MS = 5_000;

export function UsdcDeposit({
  depositId,
  usdc,
  requested,
  onCredited,
  onClose,
}: {
  depositId: string;
  usdc: UsdcInstructions;
  /** What the player asked for (the exact amount adds a few cents). */
  requested: Cents;
  onCredited: (balance: Cents) => void;
  onClose: () => void;
}) {
  const trusted = isTrustedUsdcTarget(usdc.address, usdc.mint);
  const [checking, setChecking] = useState(false);
  const [checkedOnce, setCheckedOnce] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const done = useRef(false);

  // Poll until credited (the screen can stay open past the countdown: late transfers still count).
  useEffect(() => {
    if (!trusted) return;
    let stop = false;
    const tick = async () => {
      while (!stop && !done.current) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (stop) return;
        const res = await api.depositStatus(depositId).catch(() => null);
        if (res?.deposit.status === 'succeeded' && !done.current) {
          done.current = true;
          onCredited(cents(res.balanceCents));
        }
        setNow(Date.now());
      }
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [depositId, trusted, onCredited]);

  const sent = async () => {
    setChecking(true);
    try {
      const res = await api.checkDeposit(depositId);
      if (res.deposit.status === 'succeeded' && !done.current) {
        done.current = true;
        onCredited(cents(res.balanceCents));
        return;
      }
    } catch {
      // Polling carries on either way.
    }
    setCheckedOnce(true);
    setChecking(false);
  };

  const qr = useMemo(() => (trusted ? renderSVG(usdc.address, { border: 1, ecc: 'M' }) : ''), [trusted, usdc.address]);

  if (!trusted) {
    return (
      <div className="usdc-panel">
        <p className="ios-sheet-error" role="alert">
          Something is wrong with this deposit address, so we won't show it. Don't send anything. Write to support@ripwildcard.com.
        </p>
        <div className="sheet-cta">
          <PrimaryButton type="button" onClick={onClose}>
            Close
          </PrimaryButton>
        </div>
      </div>
    );
  }

  const exact = cents(usdc.amountCents);
  const extra = exact - requested;
  const left = Math.max(0, new Date(usdc.expiresAt).getTime() - now);
  const minutes = Math.ceil(left / 60_000);

  return (
    <div className="usdc-panel">
      <div className="usdc-field">
        <span className="usdc-label">Send exactly</span>
        <div className="usdc-value-row">
          <span className="usdc-amount t-value" data-testid="usdc-amount">
            {usdc.amount} <span className="usdc-unit">USDC</span>
          </span>
          <CopyButton text={usdc.amount} label="Copy amount" />
        </div>
        {extra > 0n && <p className="usdc-hint">The extra {formatMoney(extra)} tells us it's yours. It goes to your balance.</p>}
      </div>

      <div className="usdc-field">
        <span className="usdc-label">To this Solana address</span>
        <div className="usdc-value-row">
          <code className="usdc-address" data-testid="usdc-address">
            {usdc.address.slice(0, -6)}
            <strong>{usdc.address.slice(-6)}</strong>
          </code>
          <CopyButton text={usdc.address} label="Copy address" />
        </div>
        <p className="usdc-warning">USDC on the Solana network only. Anything else can't be recovered.</p>
      </div>

      <div className="usdc-qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: qr }} />

      <ol className="usdc-steps">
        <li>In Cash App or your wallet, send <strong>USDC</strong> on the <strong>Solana</strong> network.</li>
        <li>Paste the address. Enter the exact amount.</li>
        <li>Your balance updates about a minute after it's sent.</li>
      </ol>

      <div className="sheet-cta">
        <p className="usdc-status" role="status" aria-live="polite">
          <span className="spinner small" aria-hidden="true" />
          {left > 0 ? `Waiting for your transfer · ${minutes} min left` : "Still watching. If you've sent it, it will show up here."}
        </p>
        {checkedOnce && <p className="ios-sheet-note">Not on-chain yet. Transfers can take a minute or two.</p>}
        <PrimaryButton type="button" loading={checking} onClick={() => void sent()}>
          I've sent it
        </PrimaryButton>
      </div>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="usdc-copy"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * Add funds from a linked wallet: no amount to choose and nothing exact to type. The player sends
 * any amount of USDC from a wallet they linked; the watcher credits it to them. This screen waits
 * for the balance to rise.
 */
export function LinkedUsdcDeposit({
  receive,
  from,
  startBalance,
  onCredited,
  onExact,
  onClose,
}: {
  receive: { address: string; mint: string };
  /** The linked wallets' addresses. */
  from: string[];
  startBalance: Cents;
  onCredited: (balance: Cents) => void;
  /** Sending from Cash App or an exchange instead: the exact-amount deposit. */
  onExact: () => void;
  onClose: () => void;
}) {
  const trusted = isTrustedUsdcTarget(receive.address, receive.mint);
  const [checking, setChecking] = useState(false);
  const [checkedOnce, setCheckedOnce] = useState(false);
  const done = useRef(false);
  const arrived = (balance: Cents) => {
    if (balance > startBalance && !done.current) {
      done.current = true;
      onCredited(balance);
    }
  };

  useEffect(() => {
    if (!trusted) return;
    let stop = false;
    void (async () => {
      while (!stop && !done.current) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (stop) return;
        const w = await api.wallet().catch(() => null);
        if (w) arrived(cents(w.balanceCents));
      }
    })();
    return () => {
      stop = true;
    };
  }, [trusted]);

  const sent = async () => {
    setChecking(true);
    const res = await api.checkUsdc().catch(() => null);
    if (res) arrived(cents(res.balanceCents));
    setCheckedOnce(true);
    setChecking(false);
  };

  const qr = useMemo(() => (trusted ? renderSVG(receive.address, { border: 1, ecc: 'M' }) : ''), [trusted, receive.address]);

  if (!trusted) {
    return (
      <div className="usdc-panel">
        <p className="ios-sheet-error" role="alert">
          Something is wrong with this deposit address, so we won't show it. Don't send anything. Write to support@ripwildcard.com.
        </p>
        <div className="sheet-cta">
          <PrimaryButton type="button" onClick={onClose}>
            Close
          </PrimaryButton>
        </div>
      </div>
    );
  }

  return (
    <div className="usdc-panel" data-testid="usdc-linked">
      <div className="usdc-field">
        <span className="usdc-label">From your linked wallet</span>
        <div className="usdc-linked-from">
          <code className="usdc-address">{from.map(shortAddress).join(', ')}</code>
        </div>
        <p className="usdc-hint">Send any amount. No exact amount needed.</p>
      </div>

      <div className="usdc-field">
        <span className="usdc-label">To this Solana address</span>
        <div className="usdc-value-row">
          <code className="usdc-address" data-testid="usdc-address">
            {receive.address.slice(0, -6)}
            <strong>{receive.address.slice(-6)}</strong>
          </code>
          <CopyButton text={receive.address} label="Copy address" />
        </div>
        <p className="usdc-warning">USDC on the Solana network only. Anything else can't be recovered.</p>
      </div>

      <div className="usdc-qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: qr }} />

      <div className="sheet-cta">
        <p className="usdc-status" role="status" aria-live="polite">
          <span className="spinner small" aria-hidden="true" />
          Waiting for your transfer
        </p>
        {checkedOnce && <p className="ios-sheet-note">Not on-chain yet. Transfers can take a minute or two.</p>}
        <PrimaryButton type="button" loading={checking} onClick={() => void sent()}>
          I've sent it
        </PrimaryButton>
        <button type="button" className="usdc-switch t-footnote" onClick={onExact}>
          Sending from Cash App or an exchange? Use an exact amount
        </button>
      </div>
    </div>
  );
}
