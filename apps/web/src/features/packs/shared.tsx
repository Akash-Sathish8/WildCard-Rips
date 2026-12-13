/** Small pieces shared by the shelf and the pack page. */
import { useEffect, useRef, useState, type CSSProperties, type RefObject, type SVGProps } from 'react';
import { Link } from 'react-router';
import type { ItemCard } from '../../api/types';
import { ItemVisual } from '../../art/ItemVisual';
import { stageTint } from '../../art/products/productSpec';
import { alpha as fade, css } from '../../art/color';
import { SecondaryButton } from '../../design/components';
import { OfflineIcon } from '../../design/icons';
import { ExclamationCircle } from '../rip/icons';
import { ShippingBoxIcon } from '../wallet/icons';

/**
 * BottleArt.swift BottleThumb: the bottle on a small dark tile. While its photo loads, and if it
 * never comes, the tile is plain: a drawn stand-in that turned into the real bottle a moment
 * later read as the wrong product (12 Dec 2026 user test, bottles-05).
 */
export function BottleThumb({ item, corner = 8, size = 40 }: { item: ItemCard; corner?: number; size?: number }) {
  const [ref, near] = useNearScreen<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className="pk-thumb"
      style={
        {
          width: size,
          height: size,
          borderRadius: corner,
          '--juice': css(fade(stageTint(item), 0.22)),
        } as CSSProperties
      }
      aria-hidden="true"
    >
      {near ? <ItemVisual item={item} drawnWhileLoading={false} drawnWhenMissing={false} minWidth={size * THIN_MIN} className="pk-thumb-visual" /> : null}
    </div>
  );
}

/** The least width of a bottle in its tile, as a share of the tile: a vial is never a hairline. */
const THIN_MIN = 0.25;

/**
 * True once the element comes within two screens of the viewport (and stays true). A list of a
 * few hundred items (a pack's "Show all") draws only the photos it gets near, not all of them in
 * the frame the list opens; two screens ahead, a photo is usually in before its row scrolls in.
 */
function useNearScreen<T extends Element>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: '200% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return [ref, near];
}

/**
 * The pack in the middle of the shelf, kept for the tab (sessionStorage), so Back lands on it even
 * after a refresh or a pack opened by link (12 Dec 2026 user test, first-timer-10: Back after a
 * refresh landed on the first pack). The pack page writes it too.
 */
const FOCUS_KEY = 'packs.focus';
export function rememberPackFocus(id: string | null): void {
  try {
    if (id) sessionStorage.setItem(FOCUS_KEY, id);
    else sessionStorage.removeItem(FOCUS_KEY);
  } catch {
    // Private mode: not remembered.
  }
}
export function rememberedPackFocus(): string | null {
  try {
    return sessionStorage.getItem(FOCUS_KEY);
  } catch {
    return null;
  }
}

/** PacksView.swift's ContentUnavailableView: the load worked but nothing is on sale here (a region with no packs). */
export function NoPacks() {
  return (
    <div className="pk-error pk-empty" role="status">
      <ShippingBoxIcon size={48} strokeWidth={1.3} />
      <h2>No packs in your area yet</h2>
      <p>Check back soon.</p>
    </div>
  );
}

/**
 * An address that leads nowhere (an unknown pack, a mistyped path): say so, and the way to the packs
 * (12 Dec 2026 user test, desktop-06: it used to turn into Packs without a word, or look like a lost
 * connection with a Try again that went to Packs anyway).
 */
export function NotFound({ title }: { title: string }) {
  return (
    <div className="pk-error pk-empty pk-not-found" role="status">
      <ShippingBoxIcon size={48} strokeWidth={1.3} />
      <h2>{title}</h2>
      <p>It may have moved, or the link has a typo.</p>
      <Link to="/packs" className="btn btn-secondary btn-compact">
        <span>See packs</span>
      </Link>
    </div>
  );
}

/** PacksView.swift ErrorState: what went wrong, and Try again. */
export function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="pk-error" role="alert">
      {typeof navigator !== 'undefined' && navigator.onLine === false ? <OfflineIcon size={26} /> : <ExclamationCircle size={26} />}
      <p>{message}</p>
      <SecondaryButton compact onClick={retry}>
        Try again
      </SecondaryButton>
    </div>
  );
}

/** info.circle */
export function InfoIcon({ size = 14, ...rest }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" {...rest}>
      <circle cx="10" cy="10" r="8.6" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10" cy="6.1" r="1.15" fill="currentColor" />
      <path d="M8.3 8.9h2.1v5.4M8.2 14.4h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}


/** A plain-language message for a failed load (error.localizedDescription on iOS). */
export function loadMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Something went wrong.';
}

/** chevron.backward as the iOS 26 navigation bar draws it (17pt, semibold). */
export function BackChevron() {
  return (
    <svg width="12" height="20" viewBox="0 0 12 20" fill="none" aria-hidden="true" focusable="false">
      <path d="M10.2 1.6 1.9 10l8.3 8.4" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
