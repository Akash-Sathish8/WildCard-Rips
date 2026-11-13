import { useEffect, useRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import type { Rarity } from '../api/types';
import { formatMoney, type Cents } from '../lib/money';
import { RARITY_LABEL } from '../lib/rarity';
import { WalletIcon } from './icons';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean };

export function PrimaryButton({ loading, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button {...rest} className={`btn btn-primary ${className ?? ''}`} disabled={disabled || loading} aria-busy={loading || undefined}>
      <span>{children}</span>
      {loading && <span className="spinner" aria-label="Loading" />}
    </button>
  );
}

export function SecondaryButton({ loading, compact, children, className, disabled, ...rest }: ButtonProps & { compact?: boolean }) {
  return (
    <button
      {...rest}
      className={`btn btn-secondary ${compact ? 'btn-compact' : ''} ${className ?? ''}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      <span>{children}</span>
      {loading && <span className="spinner" aria-label="Loading" />}
    </button>
  );
}

export function StatView({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <div className="stat">
      <span className="eyebrow">{label}</span>
      <span className="stat-value" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </span>
    </div>
  );
}

export function Badge({ text, tint }: { text: string; tint?: string }) {
  return (
    <span className="badge" style={tint ? ({ '--tint': tint } as CSSProperties) : undefined}>
      {text}
    </span>
  );
}

export function RarityChip({ rarity, onStage }: { rarity: Rarity; onStage?: boolean }) {
  return (
    <span
      className={`rarity-chip ${onStage ? 'on-stage' : ''}`}
      style={{ '--rc': `var(--rarity-${rarity})`, '--rc-hi': `var(--rarity-${rarity}-hi)` } as CSSProperties}
    >
      {RARITY_LABEL[rarity]}
    </span>
  );
}

/** Balance shown in nav bars; with an action (Add funds) it's a button. */
export function BalancePill({ balance, onClick }: { balance: Cents; onClick?: () => void }) {
  const body = (
    <>
      <WalletIcon size={13} />
      <span>{formatMoney(balance)}</span>
    </>
  );
  return onClick ? (
    <button type="button" className="balance-pill pressable" onClick={onClick} aria-label={`Balance ${formatMoney(balance)}. Add funds`}>
      {body}
    </button>
  ) : (
    <span className="balance-pill" aria-label={`Balance ${formatMoney(balance)}`}>
      {body}
    </span>
  );
}

export function SectionHeader({ title, trailing }: { title: string; trailing?: string }) {
  return (
    <div className="section-header">
      <h2>{title}</h2>
      {trailing && <span className="t-footnote tertiary">{trailing}</span>}
    </div>
  );
}

export function Hairline() {
  return <div className="hairline" role="presentation" />;
}

/** A bottom sheet on phones, a centered modal on wide screens. Esc and the backdrop close it. */
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // The latest onClose, without re-running the effect: callers pass inline functions, and
  // re-focusing the sheet on every render would steal focus from a field being typed in.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
