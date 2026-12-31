import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';

export interface SegmentedTab {
  key: string;
  label: string;
  disabled?: boolean;
}

/**
 * Picker(.segmented): a capsule track with a sliding thumb (packs.css .pk-segmented). Used for
 * the Packs shelves and the pack page's Steady / Classic / Wild. Keyboard: arrows move between
 * enabled tabs.
 */
export function Segmented({ tabs, value, onChange, label, className }: { tabs: SegmentedTab[]; value: string; onChange: (key: string) => void; label: string; className?: string }) {
  const at = Math.max(0, tabs.findIndex((t) => t.key === value));
  // A row wider than the screen (the categories) keeps the picked one in view. Scrolls the row only, never the page.
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = row.current;
    const picked = el?.querySelectorAll<HTMLElement>('[role="radio"]')[at];
    if (!el || !picked || el.scrollWidth <= el.clientWidth) return;
    // Room for the edge of the next one, so it's seen there is more.
    const peek = 32;
    el.scrollLeft = Math.min(picked.offsetLeft - peek, Math.max(el.scrollLeft, picked.offsetLeft + picked.offsetWidth + peek - el.clientWidth));
  }, [at, tabs.length]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : tabs.length - 1;
    let i = at;
    do i = (i + step) % tabs.length;
    while (tabs[i]!.disabled && i !== at);
    const next = tabs[i]!;
    onChange(next.key);
    (e.currentTarget.querySelector(`[data-value="${CSS.escape(next.key)}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div ref={row} className={className ? `pk-segmented ${className}` : 'pk-segmented'} role="radiogroup" aria-label={label} onKeyDown={onKey} style={{ '--seg-at': at, '--seg-n': tabs.length } as CSSProperties}>
      <span className="pk-segmented-thumb" aria-hidden="true" />
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="radio"
          data-value={t.key}
          aria-checked={t.key === value}
          tabIndex={t.key === value ? 0 : -1}
          disabled={t.disabled}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
