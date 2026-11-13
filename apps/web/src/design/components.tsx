import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ButtonHTMLAttributes, type RefObject, type CSSProperties, type ReactNode } from 'react';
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

/*
 * Sheets (iOS 26), measured from the simulator (iPhone 17 Pro).
 *
 * - `detent="medium"`: the sheet floats 8pt in from the screen's sides and bottom. iOS lays it
 *   out at the full screen width and draws it scaled by (W − 16) / W, so its content shrinks the
 *   same way; its height after scaling is 50% of the screen + 14pt.
 * - `detent="large"`: full width, its top at the safe area, no bottom inset.
 * - no detent: as tall as its content (a confirmation, say).
 *
 * A sheet presented over another (a stack) doesn't dim the page again: the sheet below it dims
 * instead, and it sits a little lower (10pt at the large detent, 5.4pt at the medium one).
 * `glass` gives the system material (a List with no background of its own shows it); otherwise
 * the sheet is the app's background, as every screen that sets its own background is.
 * From 768px wide every sheet is a centred modal.
 */
export type SheetDetent = 'medium' | 'large';

/** Open sheets' backdrops, in document (= paint) order: the last is on top. */
let sheetStack: HTMLElement[] = [];
const sheetListeners = new Set<() => void>();
const sheetsChanged = () => sheetListeners.forEach((l) => l());
const subscribeSheets = (l: () => void) => {
  sheetListeners.add(l);
  return () => sheetListeners.delete(l);
};
const getSheetStack = () => sheetStack;

/** Where this sheet is in the stack of open sheets: its depth and whether another covers it. */
function useSheetStack(open: boolean, ref: RefObject<HTMLElement | null>): { depth: number; covered: boolean } {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    sheetStack = [...sheetStack, el].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    sheetsChanged();
    return () => {
      sheetStack = sheetStack.filter((x) => x !== el);
      sheetsChanged();
    };
  }, [open, ref]);
  const stack = useSyncExternalStore(subscribeSheets, getSheetStack, getSheetStack);
  const i = ref.current ? stack.indexOf(ref.current) : -1;
  return { depth: Math.max(0, i), covered: i >= 0 && i < stack.length - 1 };
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  detent?: SheetDetent;
  /** The system glass material behind the content (a plain List). */
  glass?: boolean;
  /** The drag indicator (shown when the sheet has more than one detent, or asks for it). */
  grabber?: boolean;
  /** Always dark (over the rip stage), whatever the system appearance. */
  dark?: boolean;
  className?: string;
}

/** A bottom sheet on phones, a centered modal on wide screens. Esc and the backdrop close it. */
export function Sheet({ open, onClose, label, children, detent, glass, grabber, dark, className }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const { depth, covered } = useSheetStack(open, backdropRef);
  // The latest onClose, without re-running the effect: callers pass inline functions, and
  // re-focusing the sheet on every render would steal focus from a field being typed in.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // Esc closes only the topmost sheet.
      if (e.key === 'Escape' && !coveredRef.current) closeRef.current();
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
  const backdrop = ['sheet-backdrop', depth > 0 && 'nested', dark && 'theme-dark'].filter(Boolean).join(' ');
  const panel = ['sheet', detent && `detent-${detent}`, glass && 'glass', covered && 'covered', className].filter(Boolean).join(' ');
  return (
    <div ref={backdropRef} className={backdrop} onClick={onClose}>
      <div ref={ref} className={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        {grabber && <span className="sheet-grabber" aria-hidden="true" />}
        {children}
      </div>
    </div>
  );
}

/** A sheet's inline navigation bar: leading and trailing bar buttons, the title centred. */
export function SheetBar({ title, leading, trailing, className }: { title?: string; leading?: ReactNode; trailing?: ReactNode; className?: string }) {
  return (
    <div className={`sheet-bar ${className ?? ''}`}>
      <div className="sheet-bar-side">{leading}</div>
      {title ? <h2 className="sheet-bar-title">{title}</h2> : <span />}
      <div className="sheet-bar-side end">{trailing}</div>
    </div>
  );
}

/**
 * A bar button on iOS 26: content in a Liquid Glass capsule (a circle for an icon alone). Raised
 * over a page or a large sheet; flat inside a medium sheet (glass on glass).
 */
export function GlassButton({
  icon,
  prominent,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: boolean; prominent?: boolean; children: ReactNode }) {
  const cls = ['glass-btn', icon && 'glass-icon', prominent && 'glass-prominent', className].filter(Boolean).join(' ');
  return (
    <button type="button" {...rest} className={cls}>
      {children}
    </button>
  );
}
