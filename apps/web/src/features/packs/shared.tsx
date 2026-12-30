/** Small pieces shared by the shelf and the pack page. */
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Link } from 'react-router';
import type { ItemCard } from '../../api/types';
import { ItemVisual } from '../../art/ItemVisual';
import { stageTint } from '../../art/products/productSpec';
import { alpha as fade, css } from '../../art/color';
import { SecondaryButton } from '../../design/components';
import { OfflineIcon } from '../../design/icons';
import { holdBackPrefetch } from '../../lib/network';
import { ExclamationCircle } from '../rip/icons';
import { ShippingBoxIcon } from '../wallet/icons';
import './packs.css';

/**
 * The item on a small dark tile, as its 3D model's still. While that loads the tile is plain (12 Dec
 * 2026 user test, bottles-05).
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
      {near ? <ItemVisual item={item} small={size <= SMALL} minWidth={size * THIN_MIN} className="pk-thumb-visual" /> : null}
    </div>
  );
}

/** The small still is sharp up to this size, points. */
const SMALL = 56;

/** The least width of a bottle in its tile, as a share of the tile: a vial is never a hairline. */
const THIN_MIN = 0.25;

/**
 * True once the element comes within two screens of the viewport (and stays true). A list of a
 * few hundred items (a pack's "Show all") draws only the photos it gets near, not all of them in
 * the frame the list opens; two screens ahead, a photo is usually in before its row scrolls in.
 */
type NearObserver = { io: IntersectionObserver; callbacks: WeakMap<Element, () => void> };
const nearObservers = new Map<string, NearObserver>();
function getNearObserver(rootMargin: string): NearObserver {
  let entry = nearObservers.get(rootMargin);
  if (entry) return entry;
  const callbacks = new WeakMap<Element, () => void>();
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const cb = callbacks.get(e.target);
        if (cb) {
          callbacks.delete(e.target);
          io.unobserve(e.target);
          cb();
        }
      }
    },
    { rootMargin },
  );
  entry = { io, callbacks };
  nearObservers.set(rootMargin, entry);
  return entry;
}

function useNearScreen<T extends Element>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    // On Data Saver, only what is on screen (a row that runs off the side has the rest to come).
    const { io, callbacks } = getNearObserver(holdBackPrefetch() ? '0px' : '200% 0px');
    callbacks.set(el, () => setNear(true));
    io.observe(el);
    return () => {
      callbacks.delete(el);
      io.unobserve(el);
    };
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
export function NoPacks({ retry }: { retry: () => void }) {
  return (
    <div className="pk-error pk-empty" role="status">
      <ShippingBoxIcon size={48} strokeWidth={1.3} />
      <h2>No packs in your area yet</h2>
      <p>Check back soon.</p>
      <SecondaryButton compact onClick={retry}>
        Check again
      </SecondaryButton>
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
      <h1>{title}</h1>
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
