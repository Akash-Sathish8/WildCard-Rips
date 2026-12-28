/**
 * The pieces of an iOS 26 inset-grouped List the Profile and Provable Odds screens are built
 * from: sections (header, rounded card, footer), rows with an icon column, the disclosure
 * arrow, the system switch, and a pushed screen's navigation bar (glass back button and an
 * inline or large title).
 */
import type { CSSProperties, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { BackIcon, DisclosureIcon } from './icons';
import { navTransition } from '../../lib/navTransition';
import { afterLayers } from '../../design/backDismiss';
import './list.css';

export function ListSection({ header, footer, children, className }: { header?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`ls ${header ? 'has-header' : ''} ${footer ? 'has-footer' : ''} ${className ?? ''}`}>
      {header && <h2 className="eyebrow ls-header">{header}</h2>}
      <div className="ls-card">{children}</div>
      {footer && <div className="ls-footer">{footer}</div>}
    </section>
  );
}

/** The icon column and title of a Label in a List row. */
export function RowLabel({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <>
      {icon && <span className="ls-icon">{icon}</span>}
      <span className="ls-title">{children}</span>
    </>
  );
}

export function Disclosure() {
  return (
    <span className="ls-chevron">
      <DisclosureIcon />
    </span>
  );
}

/** The system switch: 63×28, green when on. */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
  id,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  label: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="ls-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="ls-switch-knob" />
    </button>
  );
}

/** Back to where the user came from, or to `fallback` when this screen was opened directly. */
export function useBack(fallback: string): () => void {
  const navigate = useNavigate();
  return () =>
    afterLayers(() => {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      navTransition('pop', () => (idx > 0 ? void navigate(-1) : void navigate(fallback, { replace: true })));
    });
}

/**
 * A pushed screen's navigation bar: the floating back button, plus the title inline in the bar
 * (`.navigationBarTitleDisplayMode(.inline)`). Large titles are rendered by the page itself.
 */
export function NavBar({ title, inline, fallback = '/profile' }: { title: string; inline?: boolean; fallback?: string }) {
  const back = useBack(fallback);
  return (
    <header className="navbar">
      <button type="button" className="navbar-back" onClick={back} aria-label="Back">
        <BackIcon />
      </button>
      {inline && <h1 className="navbar-title">{title}</h1>}
    </header>
  );
}

/** A footer line coloured as an error. */
export function FooterError({ children }: { children: ReactNode }) {
  return <span style={{ color: 'var(--negative)' } as CSSProperties}>{children}</span>;
}
