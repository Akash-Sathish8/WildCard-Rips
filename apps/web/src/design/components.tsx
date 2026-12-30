import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ComponentPropsWithRef, type PointerEvent as ReactPointerEvent, type RefObject, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Rarity } from '../api/types';
import { formatMoney, type Cents } from '../lib/money';
import { isHit, RARITY_LABEL } from '../lib/rarity';
import { Motion, springWith } from '../features/vault/curves';
import { curveTiming, EXIT, FADE, MODAL } from './motion';
import { WalletIcon } from './icons';
import { useBackDismiss } from './backDismiss';
import { currentOpener } from './opener';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean };

export function PrimaryButton({ loading, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button {...rest} className={`btn btn-primary ${className ?? ''}`} disabled={disabled || loading} aria-busy={loading || undefined}>
      <span>{children}</span>
      {loading && <span className="spinner" role="status" aria-label="Loading" />}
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
      {loading && <span className="spinner" role="status" aria-label="Loading" />}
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

/** `stamp`: a reveal moment, where a hit (rare or better) is set in the kit's stamp face. */
export function RarityChip({ rarity, onStage, stamp }: { rarity: Rarity; onStage?: boolean; stamp?: boolean }) {
  return (
    <span
      className={`rarity-chip ${onStage ? 'on-stage' : ''} ${stamp && isHit(rarity) ? 'hit' : ''}`}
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
    <span className="balance-pill">
      <span className="visually-hidden">Balance </span>
      {body}
    </span>
  );
}

export function SectionHeader({ title, trailing }: { title: string; trailing?: string }) {
  return (
    <div className="section-header">
      <h2 className="eyebrow">{title}</h2>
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

/**
 * Which layer sheets and alerts open in. 'stage': over the rip, which covers the whole app; the
 * rip provides it. Sheets and alerts are drawn at the end of <body>, so they can't take their
 * place from the element they were opened in.
 */
export const OverlayLayer = createContext<'page' | 'stage'>('page');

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
  /** Once it has finished animating away after closing (SwiftUI's sheet onDismiss). */
  onExited?: () => void;
  /**
   * Once it has finished arriving. Focus a field here, not on open: a keyboard opening mid-slide
   * pans the page under a sheet that's still moving.
   */
  onSettled?: () => void;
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

/** Keep an exiting surface mounted through its own fade, ignoring children's transitions. */
export function usePresence(open: boolean) {
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  const leaving = present && !open;
  useEffect(() => {
    if (!leaving) return;
    // The longest exit (the drawer's), with a frame or two to spare.
    const t = setTimeout(() => setPresent(false), EXIT.duration + 100);
    return () => clearTimeout(t);
  }, [leaving]);
  const finish = (e: { target: EventTarget; currentTarget: EventTarget; propertyName?: string }) => {
    if (leaving && e.target === e.currentTarget && (!e.propertyName || e.propertyName === 'opacity')) setPresent(false);
  };
  return { present, leaving, onAnimationEnd: finish, onTransitionEnd: finish };
}

/**
 * Keep Tab inside a modal (a sheet, an alert, the rip stage): from the last control it wraps to
 * the first, and Shift-Tab the other way, so keyboard focus never wanders into the page behind.
 */
export function trapTab(e: KeyboardEvent, container: HTMLElement | null): void {
  if (e.key !== 'Tab' || !container) return;
  const items = [
    ...container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => el.getClientRects().length > 0 && !el.closest('[inert], [aria-hidden="true"]'));
  if (items.length === 0) {
    e.preventDefault();
    return;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  const inside = active instanceof Node && container.contains(active);
  if (e.shiftKey && (!inside || active === first || active === container)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (!inside || active === last)) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * The on-screen keyboard's height over the page, as `--kb` on the root, while a sheet is open.
 * iOS Safari doesn't shrink the layout viewport for its keyboard (and ignores
 * interactive-widget), so a sheet at the bottom would sit under it; the stylesheet lifts sheets by
 * `--kb` with `translate`, which doesn't touch the sheet's own transform animations.
 *
 * `data-short` on the root: what's left above the keyboard is less than a small phone's sheet needs
 * (either platform; Android shrinks the page itself). Sheets then drop what isn't the form, and the
 * field being typed in is kept clear of the button under it.
 */
const SHORT = 440;
let keyboardWatchers = 0;
function updateKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  // Under 80 px is a toolbar or a rounding, not a keyboard.
  document.documentElement.style.setProperty('--kb', `${kb >= 80 ? kb : 0}px`);
  // Zoomed in, the visible part is small with no keyboard up.
  document.documentElement.toggleAttribute('data-short', vv.height * vv.scale < SHORT);
}
/** The keyboard came or went. (Not on a scroll: they'd be pulled back to the field while looking around.) */
function onKeyboard() {
  updateKeyboard();
  keepFieldInView();
}
/** The field being typed in, scrolled clear of what's pinned over and under it (scroll-margin, components.css). */
function keepFieldInView() {
  const field = document.activeElement;
  if (document.documentElement.hasAttribute('data-short') && field?.matches('.sheet :is(input, textarea)')) field.scrollIntoView({ block: 'nearest' });
}
function watchKeyboard(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => undefined;
  const root = document.documentElement;
  const update = updateKeyboard;
  if (keyboardWatchers++ === 0) {
    vv.addEventListener('resize', onKeyboard);
    vv.addEventListener('scroll', update);
    document.addEventListener('focusin', keepFieldInView);
    update();
  }
  return () => {
    if (--keyboardWatchers === 0) {
      vv.removeEventListener('resize', onKeyboard);
      vv.removeEventListener('scroll', update);
      document.removeEventListener('focusin', keepFieldInView);
      root.removeAttribute('data-short');
      root.style.removeProperty('--kb');
    }
  };
}

/** Whether the sheet around a component has finished arriving, and who's waiting for it to. */
interface Arrival {
  settled: boolean;
  waiting: Set<() => void>;
}
const SheetArrival = createContext<Arrival | null>(null);

/**
 * Runs `fn` once the sheet this is in has finished sliding in (at once outside a sheet, or in one
 * already up): a field focused then opens the keyboard over a still sheet, not one mid-slide.
 * Not at all if they're in a field by then: on a slow phone the cursor jumped from City to First
 * name as they typed, and the rest of the word went there. Returns a cancel.
 */
export function useWhenSheetSettles(): (fn: () => void) => () => void {
  const arrival = useContext(SheetArrival);
  return (fn) => {
    if (!arrival || arrival.settled) {
      fn();
      return () => undefined;
    }
    const run = () => {
      if (!document.activeElement?.matches('input, select, textarea')) fn();
    };
    arrival.waiting.add(run);
    return () => arrival.waiting.delete(run);
  };
}

/**
 * Scroll locks on the page, counted: it scrolls again once the last sheet (or the rip stage) lets
 * go. Everything that holds the page still goes through here: a lock of its own would save another
 * lock's "hidden" as the page's own and put it back after both had gone.
 */
let scrollLocks = 0;
let unlocked = { overflow: '', paddingRight: '' };
export function lockScroll(): () => void {
  if (scrollLocks++ === 0) {
    const body = document.body;
    unlocked = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
    // A classic scrollbar going away would widen the page under the sheet: keep its room.
    const bar = window.innerWidth - document.documentElement.clientWidth;
    if (bar > 0) body.style.paddingRight = `${bar}px`;
    body.style.overflow = 'hidden';
  }
  return () => {
    if (--scrollLocks === 0) {
      document.body.style.overflow = unlocked.overflow;
      document.body.style.paddingRight = unlocked.paddingRight;
    }
  };
}

type SheetMotion = {
  panel: Animation | null;
  dim: Animation | null;
  /** Sliding to a new height (see the ResizeObserver). */
  resize: Animation | null;
  rest: string | null;
  dragged: boolean;
  /** Flicked closed: the spring away starts at this speed (distance left per second). */
  fling: number | null;
  dragging: boolean;
};

/** A curve as WAAPI timing: its own duration, sampled into linear(). */

/** How far `transform` sits below `rest` (both computed), in px. */
function offsetY(transform: string, rest: string): number {
  const at = (t: string) => (t && t !== 'none' ? new DOMMatrixReadOnly(t).m42 : 0);
  return at(transform) - at(rest);
}

/** A swipe faster than this (px/ms) dismisses, however short (Emil Kowalski's sheet threshold). */
const DISMISS_VELOCITY = 0.11;
/** Dragged up past its rest: it gives less and less, like iOS (at most about this many px). */
const rubberBand = (dy: number, limit = 60) => -limit * (1 - 1 / ((-dy * 0.55) / limit + 1));
/** Where a drag may start: the grabber or the bar, not a control in it. */
const DRAG_HANDLE = '.sheet-grabber, .sheet-bar, [data-sheet-drag]';
const NOT_DRAGGABLE = 'button, a, input, select, textarea, label, [role="button"]';

/**
 * A bottom sheet on phones, a centered modal on wide screens. Esc and the backdrop close it.
 *
 * It animates in and out (Motion.sheet; a fade and a small scale as a modal; a fade under Reduce
 * Motion), and stays mounted, showing what it showed, until it's gone. Closing it halfway in (or
 * opening it halfway out) turns it around from where it is.
 */
export function Sheet({ open, onClose, onExited, onSettled, label, children, detent, glass, grabber, dark, className }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const { depth, covered } = useSheetStack(open, backdropRef);
  const layer = useContext(OverlayLayer);
  // A closing nested sheet has already left the focus stack. Keep its dim hidden until unmount.
  const wasNested = useRef(false);
  useLayoutEffect(() => {
    if (open) wasNested.current = depth > 0;
  }, [open, depth]);
  // On screen: open, or on its way out.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  // What it showed while open stays while it leaves (callers often clear their data on close).
  const shown = useRef(children);
  if (open) shown.current = children;
  // Every opening is a fresh sheet, even one reopened while it was still on its way out: its
  // content mounts again, so a withdrawal's sent state or an old error never shows a second time.
  const [generation, setGeneration] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setGeneration((g) => g + 1);
  }
  // The latest onClose, without re-running the effect: callers pass inline functions, and
  // re-focusing the sheet on every render would steal focus from a field being typed in.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const exitedRef = useRef(onExited);
  exitedRef.current = onExited;
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;
  const arrival = useRef<Arrival>({ settled: false, waiting: new Set() });
  if (!open) arrival.current.settled = false;
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  useEffect(() => {
    if (!open) return;
    const prev = currentOpener();
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // Esc closes only the topmost sheet; Tab stays inside it.
      if (coveredRef.current) return;
      if (e.key === 'Escape') {
        // Used up here: whatever the sheet is over must not close on the same press.
        e.preventDefault();
        closeRef.current();
      } else trapTab(e, ref.current);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, [open]);
  // Before the first frame, so the page can't shift under a sheet already on its way in.
  useLayoutEffect(() => (open ? lockScroll() : undefined), [open]);
  useEffect(() => (open ? watchKeyboard() : undefined), [open]);
  // Back (browser, Android, Safari's edge swipe) closes the sheet, not the page under it.
  useBackDismiss(open, () => closeRef.current());

  const markSettled = () => {
    const arrived = arrival.current;
    if (arrived.settled) return;
    arrived.settled = true;
    arrived.waiting.forEach((fn) => fn());
    arrived.waiting.clear();
    settledRef.current?.();
  };

  // In and out, on the compositor; each start reads where the sheet is now, so a turnaround
  // carries on from there instead of jumping to an end.
  const motion = useRef<SheetMotion>({ panel: null, dim: null, resize: null, rest: null, dragged: false, fling: null, dragging: false });
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!present || !panel) return;
    const m = motion.current;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wide = matchMedia('(min-width: 768px)').matches;
    // Its own resting transform (a medium sheet floats, scaled), read while nothing animates it.
    if (m.rest === null) m.rest = getComputedStyle(panel).transform;
    const rest = m.rest === 'none' ? '' : m.rest;
    const home: Keyframe = { opacity: 1, transform: rest || 'none' };
    const away: Keyframe = reduced
      ? { opacity: 0, transform: rest || 'none' }
      : wide
        ? { opacity: 0, transform: `scale(0.96) ${rest}`.trim() }
        : { opacity: 1, transform: `translateY(100%) ${rest}`.trim() };
    // Mid-animation, or let go of mid-drag: carry on from where it is.
    const style = m.panel || m.resize || m.dragged ? getComputedStyle(panel) : null;
    m.dragged = false;
    const fling = m.fling;
    m.fling = null;
    const from: Keyframe = style ? { opacity: Number(style.opacity), transform: style.transform } : open ? away : home;
    // Phone: up on the sheet spring; away on the drawer curve, or (flicked) a spring that starts
    // at the finger's speed. Wide: a centred modal arrives in 300 ms and fades out in 200.
    const timing: KeyframeAnimationOptions = reduced
      ? FADE
      : wide
        ? open
          ? MODAL
          : FADE
        : open
          ? curveTiming(Motion.sheet())
          : fling !== null
            ? curveTiming(springWith(0.36, 0.86, fling))
            : EXIT;
    m.panel?.cancel();
    m.resize?.cancel();
    m.resize = null;
    const a = panel.animate([from, open ? home : away], { ...timing, fill: 'forwards' });
    // A drag's inline position is now the animation's first frame.
    panel.style.transform = '';
    m.panel = a;

    // The dim moves with the sheet: the same time and curve, so the page is never left bright
    // under a sheet still on screen, or dark before the sheet is up.
    const dim = dimRef.current;
    if (dim) {
      // Read before clearing the finger's inline opacity, including a re-grab during spring-back.
      const dimFrom = m.dim || dim.style.opacity ? Number(getComputedStyle(dim).opacity) : open ? 0 : 1;
      dim.style.opacity = '';
      m.dim?.cancel();
      m.dim = dim.animate([{ opacity: dimFrom }, { opacity: open ? 1 : 0 }], { duration: timing.duration, easing: reduced ? FADE.easing : timing.easing, fill: 'forwards' });
    }

    a.onfinish = () => {
      if (m.panel !== a) return;
      if (open) {
        // At rest: hand back to the stylesheet (the same values), so nothing stays pinned.
        a.cancel();
        m.dim?.cancel();
        m.panel = null;
        m.dim = null;
        markSettled();
      } else {
        motion.current = { panel: null, dim: null, resize: null, rest: null, dragged: false, fling: null, dragging: false };
        setPresent(false);
        exitedRef.current?.();
      }
    };
  }, [open, present]);

  // Its content changing height (a step, an error, a quote arriving) moves its edge with the sheet
  // spring instead of in one frame: on a phone the top edge (it grows from the bottom), on a wide
  // screen both edges (it's centred). The content itself is laid out at once; only the sheet slides.
  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const m = motion.current;
    let last = panel.offsetHeight;
    let viewport = `${window.innerWidth}x${window.innerHeight}`;
    const ro = new ResizeObserver(() => {
      const h = panel.offsetHeight;
      const delta = h - last;
      last = h;
      const now = `${window.innerWidth}x${window.innerHeight}`;
      const rotated = now !== viewport;
      viewport = now;
      if (Math.abs(delta) < 2 || rotated || m.panel || m.dragging || !panel.isConnected) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const wide = matchMedia('(min-width: 768px)').matches;
      const rest = m.rest && m.rest !== 'none' ? m.rest : '';
      // Already sliding from an earlier change: start from where it is now.
      const current = m.resize ? offsetY(getComputedStyle(panel).transform, rest) : 0;
      m.resize?.cancel();
      const shift = current + (wide ? delta / 2 : delta);
      // Shrinking lifts a bottom sheet off the bottom for a moment: its own colour fills under it.
      if (!wide && shift < 0) panel.style.boxShadow = `0 ${Math.ceil(-shift) + 24}px 0 var(--sheet-surface), var(--sheet-edge)`;
      const a = panel.animate([{ transform: `translateY(${shift}px) ${rest}`.trim() }, { transform: rest || 'none' }], curveTiming(Motion.sheet()));
      m.resize = a;
      a.onfinish = a.oncancel = () => {
        if (m.resize === a) m.resize = null;
        // Unless a newer slide has taken over (and set its own).
        if (!m.resize) panel.style.boxShadow = '';
      };
    });
    ro.observe(panel);
    return () => ro.disconnect();
  }, [open]);

  /** Where the last press began: beside the sheet (true, also for a click with no press) or on it. */
  const pressedBeside = useRef(true);

  // Pull it down by the grabber or the bar to close it (phones; a modal on wide screens isn't
  // dragged). It follows the finger, resists being pulled up, and closes on a quick flick or past
  // a third of its height; otherwise it springs back. The release keeps the finger's speed.
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const panel = ref.current;
    const target = e.target as Element;
    if (!open || coveredRef.current || !panel || e.button !== 0 || !e.isPrimary || motion.current.dragging) return;
    if (!target.closest(DRAG_HANDLE) || target.closest(NOT_DRAGGABLE)) return;
    if (matchMedia('(min-width: 768px)').matches) return;
    const m = motion.current;
    const restTransform = m.rest && m.rest !== 'none' ? m.rest : '';
    // Caught on its way in (or back): it stops under the finger and the drag starts from there.
    let y0 = 0;
    const moving = m.panel ?? m.resize;
    if (moving) {
      y0 = offsetY(getComputedStyle(panel).transform, restTransform);
      const dim = dimRef.current;
      const o = dim ? getComputedStyle(dim).opacity : '';
      moving.cancel();
      m.panel = null;
      m.resize = null;
      m.dim?.cancel();
      m.dim = null;
      if (dim) dim.style.opacity = o;
      panel.style.transform = `translateY(${y0}px) ${restTransform}`.trim();
    }
    const height = panel.offsetHeight;
    const startY = e.clientY - y0;
    /** The last ~100 ms of the finger, for its speed at release. */
    const samples: { y: number; t: number }[] = [{ y: e.clientY, t: e.timeStamp }];
    let dy = y0;
    let y = y0;
    m.dragging = true;
    panel.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      dy = ev.clientY - startY;
      samples.push({ y: ev.clientY, t: ev.timeStamp });
      while (samples.length > 2 && ev.timeStamp - samples[0]!.t > 100) samples.shift();
      y = dy >= 0 ? dy : rubberBand(dy);
      panel.style.transform = `translateY(${y}px) ${restTransform}`.trim();
      if (dimRef.current) dimRef.current.style.opacity = String(Math.max(0, 1 - Math.max(0, y) / height));
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      panel.removeEventListener('pointermove', move);
      panel.removeEventListener('pointerup', up);
      panel.removeEventListener('pointercancel', up);
      m.dragging = false;
      // px/ms over the last 80 ms (one noisy event, or a pause just before lifting, doesn't decide it).
      const recent = samples.filter((s) => ev.timeStamp - s.t <= 80);
      const first = recent[0] ?? samples[samples.length - 1]!;
      const lastS = samples[samples.length - 1]!;
      const velocity = lastS.t - first.t > 0 ? (lastS.y - first.y) / (lastS.t - first.t) : 0;
      if (ev.type === 'pointerup' && dy > 0 && (velocity > DISMISS_VELOCITY || dy > height / 3)) {
        m.dragged = true;
        // Its speed over the distance left, as a share of it per second.
        const v0 = (velocity * 1000) / Math.max(1, height - dy);
        m.fling = v0 > 1 ? Math.min(v0, 40) : null;
        closeRef.current();
        return;
      }
      if (y === 0) {
        panel.style.transform = '';
        if (dimRef.current) dimRef.current.style.opacity = '';
        markSettled();
        return;
      }
      // Back to rest on the sheet spring, from where the finger left it and at its speed.
      const v0 = Math.max(-40, Math.min(40, (-velocity * 1000) / y));
      const timing = curveTiming(springWith(0.36, 0.86, v0));
      const from = panel.style.transform;
      panel.style.transform = '';
      const back = panel.animate([{ transform: from }, { transform: restTransform || 'none' }], timing);
      m.panel = back;
      back.onfinish = () => {
        if (m.panel !== back) return;
        m.panel = null;
        m.dim = null;
        markSettled();
      };
      const dim = dimRef.current;
      if (dim) {
        const o = Number(dim.style.opacity || 1);
        dim.style.opacity = '';
        m.dim = dim.animate([{ opacity: o }, { opacity: 1 }], timing);
      }
    };
    panel.addEventListener('pointermove', move);
    panel.addEventListener('pointerup', up);
    panel.addEventListener('pointercancel', up);
  };

  if (!present) return null;
  const backdrop = ['sheet-backdrop', (open ? depth > 0 : wasNested.current) && 'nested', dark && 'theme-dark', layer === 'stage' && 'on-stage', !open && 'closing'].filter(Boolean).join(' ');
  const panel = ['sheet', detent && `detent-${detent}`, glass && 'glass', covered && 'covered', className].filter(Boolean).join(' ');
  // Drawn at the end of <body>, never inside the page or the sheet that opened it: a sheet over
  // another is never dimmed, hidden or clipped along with the one below it.
  return createPortal(
    // Closes on a tap that began beside the sheet. One that began on it and ended beside it (the sheet
    // slid down under the finger as the keyboard went) is also a click here, and lost the sign-up.
    <div
      ref={backdropRef}
      className={backdrop}
      onPointerDown={(e) => {
        pressedBeside.current = !ref.current?.contains(e.target as Node);
      }}
      onClick={
        open
          ? () => {
              if (pressedBeside.current) onClose();
              pressedBeside.current = true;
            }
          : undefined
      }
    >
      <div ref={dimRef} className="sheet-dim" aria-hidden="true" />
      <div
        ref={ref}
        className={panel}
        role="dialog"
        aria-modal={open || undefined}
        aria-hidden={open ? undefined : true}
        aria-label={label}
        tabIndex={-1}
        inert={!open || undefined}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={onPointerDown}
      >
        {grabber && <span className="sheet-grabber" aria-hidden="true" />}
        <SheetArrival.Provider value={arrival.current}>
          <Fragment key={generation}>{open ? children : shown.current}</Fragment>
        </SheetArrival.Provider>
      </div>
    </div>,
    document.body,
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
}: ComponentPropsWithRef<'button'> & { icon?: boolean; prominent?: boolean; children: ReactNode }) {
  const cls = ['glass-btn', icon && 'glass-icon', prominent && 'glass-prominent', className].filter(Boolean).join(' ');
  return (
    <button type="button" {...rest} className={cls}>
      {children}
    </button>
  );
}

/**
 * A row of filter chips, one selected (iOS FilterChipRow): Vault categories, wallet activity,
 * collection. The capsule is 32px, the hit area 44px.
 */
export function ChipRow<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly { id: T; label: string; divider?: string; muted?: boolean }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  const selected = Math.max(0, options.findIndex((o) => o.id === value));
  const active = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    // Back, a reset to All, or a tap on a clipped chip can leave the selection offscreen.
    // Scroll this row only. scrollIntoView would also move the page under the pointer.
    const chip = active.current;
    const row = chip?.parentElement;
    if (!chip || !row) return;
    if (row.scrollWidth > row.clientWidth) {
      const inset = 6;
      const left = Math.min(chip.offsetLeft - inset, Math.max(row.scrollLeft, chip.offsetLeft + chip.offsetWidth + inset - row.clientWidth));
      const smooth = mounted.current && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      row.scrollTo({ left: selected === 0 ? 0 : left, behavior: smooth ? 'smooth' : 'instant' });
    }
    mounted.current = true;
  }, [selected, value]);
  return (
    <div
      className={`chip-row ${className ?? ''}`}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
        const i = buttons.findIndex((b) => b === e.target);
        if (i < 0) return;
        const n = buttons.length;
        const next = ({ ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const at = (next + n) % n;
        buttons[at]!.focus({ preventScroll: true });
        onChange(options[at]!.id);
      }}
    >
      {options.map((o, i) => (
        <Fragment key={o.id}>
          {o.divider && <span className="chip-divider" aria-hidden="true">{o.divider}</span>}
          <button
            ref={selected === i ? active : undefined}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            tabIndex={selected === i ? 0 : -1}
            className="chip"
            data-muted={o.muted || undefined}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        </Fragment>
      ))}
    </div>
  );
}
