import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';

export interface ShelfTab {
  key: string;
  label: string;
}

/**
 * The gap that puts the row's right edge in the middle of a word: cut between two tabs, a row that goes
 * on looks like one that's over. Null: they all fit.
 */
export function cutGap(widths: readonly number[], room: number): number | null {
  const words = widths.reduce((a, b) => a + b, 0);
  if (words + 20 * (widths.length - 1) <= room) return null;
  // Where a word is gone from sight: halfway through the fade (packs.css).
  const edge = room + 10;
  let best = { gap: 20, cost: Infinity };
  for (let gap = 12; gap <= 30; gap++) {
    let x = 0;
    for (const w of widths) {
      // How far off the middle of the word, and how far from the usual gap.
      const off = Math.abs((edge - x) / w - 0.5);
      const cost = Math.max(0, off - 0.15) * 100 + Math.abs(gap - 20);
      if (off < 0.5 && cost < best.cost) best = { gap, cost };
      x += w + gap;
    }
  }
  return best.gap;
}

/**
 * The Packs screen's tabs (packs.css .pk-tabs): one per kind of item, in a row that scrolls sideways
 * when the screen is narrower, and the Vault, which has everything, always in view at the end of it.
 * Keyboard: arrows move between tabs.
 */
export function ShelfTabs({ tabs, pinned, value, onChange }: { tabs: ShelfTab[]; pinned?: ShelfTab; value: string; onChange: (key: string) => void }) {
  const all = pinned ? [...tabs, pinned] : tabs;
  const row = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const fit = () => {
      // Up to where the row stops: the rule before the Vault, or the end of the line.
      const box = el.parentElement!;
      const after = [...box.children].slice(1).reduce((n, c) => n + (c as HTMLElement).offsetWidth + parseFloat(getComputedStyle(c).marginRight), 0);
      const { marginLeft, paddingLeft, paddingRight } = getComputedStyle(el);
      const room = box.clientWidth - after - parseFloat(marginLeft) - parseFloat(paddingLeft) - parseFloat(paddingRight);
      const gap = window.matchMedia('(min-width: 768px)').matches ? null : cutGap([...el.children].map((c) => c.getBoundingClientRect().width), room);
      if (gap === null) el.style.removeProperty('gap');
      else el.style.gap = `${gap}px`;
    };
    fit();
    // The screen turning, and the words' own size once their type is in.
    const ro = new ResizeObserver(fit);
    ro.observe(el.parentElement!);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [tabs.length]);
  // The picked tab stays in view, with the edge of the next one. Scrolls the row only, never the page.
  useLayoutEffect(() => {
    const el = row.current;
    const picked = el?.querySelector<HTMLElement>('[aria-checked="true"]');
    const still = !placed.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    placed.current = true;
    if (!el || !picked) return;
    const peek = 48;
    const left = Math.max(0, Math.min(picked.offsetLeft - peek, Math.max(el.scrollLeft, picked.offsetLeft + picked.offsetWidth + peek - el.clientWidth)));
    if (Math.abs(left - el.scrollLeft) > 1) el.scrollTo({ left, behavior: still ? 'auto' : 'smooth' });
  }, [value, tabs.length]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const at = Math.max(0, all.findIndex((t) => t.key === value));
    const next = all[(at + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]!;
    onChange(next.key);
    // The row scrolls to it itself, above.
    e.currentTarget.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.key)}"]`)?.focus({ preventScroll: true });
  };
  const tab = (t: ShelfTab) => (
    <button key={t.key} type="button" role="radio" data-value={t.key} aria-checked={t.key === value} tabIndex={t.key === value ? 0 : -1} onClick={() => onChange(t.key)}>
      {t.label}
    </button>
  );
  return (
    <div className="pk-tabs" role="radiogroup" aria-label="Shelf" onKeyDown={onKey}>
      <div className="pk-tabs-row" ref={row}>{tabs.map(tab)}</div>
      {pinned ? (
        <>
          <span className="pk-tabs-rule" aria-hidden="true" />
          {tab(pinned)}
        </>
      ) : null}
    </div>
  );
}
