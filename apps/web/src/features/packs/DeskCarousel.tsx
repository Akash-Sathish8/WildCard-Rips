/**
 * The packs carousel on wide screens (≥ 768px): three or five packs in a row, moved by transforms
 * rather than a scroll container, so it glides like the phone's and the gaps stay even.
 *
 * Every pack sits `d` slots from the middle (fractional while moving). It shrinks, dims and leans
 * as on phones (scale 1 − 0.38·away, opacity 1 − 0.58·away, 4° per slot, fully "away" at the reach),
 * and its centre is placed by integrating the boxes' widths out from the middle, so the space a
 * neighbour frees by shrinking is taken up: the visible gap between any two boxes is the same.
 *
 * The row starts at the left (Akash, 13 Dec 2026; desktop-12: the first pack in the middle left
 * the left half empty): the view follows the focused pack only once it is past the first `reach`
 * slots, and stops short of the end the same way, so the row always fills the width. A shelf
 * that fits whole sits centred. Sizes still follow the focused pack, so it is the big one wherever
 * it stands, and the pack's name, price and View pack move under it (`--pk-focus-x`).
 *
 * Moves: drag (the release velocity carries into a spring, Motion.momentum), a horizontal trackpad
 * swipe, the arrows, ← →, or a click on a side pack, which brings it to the middle. Reduced motion:
 * no lean, and the row jumps rather than springs.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import type { PackSummary } from '../../api/types';
import { ChevronLeft, ChevronRight } from '../../design/icons';
import { cents, formatMoney } from '../../lib/money';
import { smallViewportHeight } from '../../design/viewport';
import { springState } from '../vault/curves';

/** Motion.momentum: spring(response 0.42, damping 0.78), softened a touch for a row of boxes. */
const RESPONSE = 0.42;
const DAMPING = 0.86;
/** How far (seconds of travel) a release's velocity projects the resting pack. */
const PROJECT = 0.16;
/** Pixels a press moves before it's a drag rather than a click. */
const DRAG_SLOP = 6;

interface Props {
  packs: PackSummary[];
  focused: string;
  onFocus: (id: string) => void;
  onOpen: (p: PackSummary) => void;
  /** The box drawn in each slot; `rotates` while it rests in the middle. */
  Box: ComponentType<{ pack: PackSummary; rotates: boolean }>;
  /** The picker's handle: bring pack `i` to the middle. */
  apiRef?: RefObject<{ go: (i: number) => void } | null>;
  /** A short screen (a phone on its side): the row is no taller than the screen under it. */
  fitHeight?: boolean;
}

/** s(u): the scale `u` slots from the middle. */
const scaleAt = (u: number, reach: number) => 1 - 0.38 * Math.min(Math.abs(u) / reach, 1);

/** ∫₀ᵈ s(u) du: the row's length, in box widths, from the middle out to `d`. */
function lengthTo(d: number, reach: number): number {
  const a = Math.abs(d);
  const k = 0.38 / reach;
  const s = a <= reach ? a - (k * a * a) / 2 : reach - (k * reach * reach) / 2 + (a - reach) * 0.62;
  return Math.sign(d) * s;
}

export function DeskCarousel({ packs, focused, onFocus, onOpen, Box, apiRef, fitHeight = false }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLDivElement | null)[]>([]);
  const [width, setWidth] = useState(0);
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // On a short screen: the height from the row's top to the screen's bottom (100svh), so the whole
  // box shows on the first screen (sizes-02: a phone on its side showed the top of a box).
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!fitHeight) {
      setRoom(null);
      return;
    }
    const measure = () => {
      let top = 0;
      for (let n: HTMLElement | null = frame.current; n; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
      setRoom(Math.round(smallViewportHeight() - top - 16));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [fitHeight]);

  // Geometry: five across from 960px, else three (the old slots), the box as before.
  const five = width >= 960;
  const slot = width / (five ? 5 : 3);
  const box = Math.min(slot * 1.08, 250, room === null ? Infinity : Math.max(90, (room * 0.8) / 1.14));
  const height = (box / 0.8) * 1.14;
  const reach = five ? 2 : 1;
  const gap = Math.max(16, box * 0.12);

  const last = packs.length - 1;
  const focusedIndex = Math.max(
    0,
    packs.findIndex((p) => p.id === focused),
  );

  /** Where the row is, in slots (the middle pack's index, fractional while moving). */
  const pos = useRef(focusedIndex);
  /** A press on the row, until it's released; `dragging` once it has moved past the slop. */
  const drag = useRef<{ id: number; x0: number; p0: number; dragging: boolean; samples: { t: number; p: number }[] } | null>(null);
  const dragged = useRef(false);
  const target = useRef(focusedIndex);
  const raf = useRef(0);
  const reported = useRef(focusedIndex);
  const [resting, setResting] = useState(focusedIndex);
  const [centre, setCentre] = useState(focusedIndex);
  /** Sent to a pack by the picker: the packs the row glides past don't take the middle on the way. */
  const heading = useRef(false);

  const paint = useCallback(() => {
    const p = pos.current;
    // Where each pack's centre is, sized by its distance from the focused pack: from `x` of the
    // focused point, shifted so the view (the clamped position) sits in the middle.
    const xAt = (d: number) => gap * d + box * lengthTo(d, reach);
    const lo = reach;
    const hi = last - reach;
    const view = lo > hi ? last / 2 : Math.max(lo, Math.min(hi, p));
    // The view point's place in a row centred on the focused pack (interpolated between packs).
    const v0 = Math.floor(view);
    const v1 = Math.min(last, v0 + 1);
    const shift = -(xAt(v0 - p) + (xAt(v1 - p) - xAt(v0 - p)) * (view - v0));
    frame.current?.parentElement?.style.setProperty('--pk-focus-x', `${Math.round(shift)}px`);
    items.current.forEach((el, i) => {
      if (!el) return;
      const d = i - p;
      const phase = Math.max(-1, Math.min(1, d / reach));
      const away = Math.abs(phase);
      const x = xAt(d) + shift;
      // Past the edges the boxes fade out rather than crowd them.
      const slotsOut = Math.abs(i - view);
      const beyond = Math.max(0, Math.min(1, reach + 1 - slotsOut));
      el.style.transform = `translate3d(${x}px, 0, 0) scale(${scaleAt(d, reach)}) rotate(${reduceMotion ? 0 : phase * 4}deg)`;
      el.style.opacity = String((1 - 0.58 * away) * (slotsOut <= reach ? 1 : beyond));
      // Stacking and visibility change a few times a glide, not every frame: written only then,
      // so the compositor isn't asked to re-sort the row on each step.
      const z = String(100 - Math.round(Math.abs(d) * 10));
      if (el.style.zIndex !== z) el.style.zIndex = z;
      const vis = slotsOut > reach + 1 ? 'hidden' : 'visible';
      if (el.style.visibility !== vis) el.style.visibility = vis;
    });
    const nearest = Math.max(0, Math.min(last, Math.round(p)));
    if (nearest !== reported.current && !heading.current) {
      reported.current = nearest;
      setCentre(nearest);
      onFocus(packs[nearest]!.id);
    }
  }, [box, gap, reach, reduceMotion, last, packs, onFocus]);
  const paintRef = useRef(paint);
  paintRef.current = paint;

  const stop = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
  };

  /** Spring from where the row is (with velocity `v0`, slots/s) to pack `i`. */
  const settle = useCallback(
    (i: number, v0 = 0) => {
      const to = Math.max(0, Math.min(last, i));
      target.current = to;
      stop();
      if (reduceMotion) {
        pos.current = to;
        heading.current = false;
        paintRef.current();
        setResting(to);
        return;
      }
      const x0 = pos.current - to;
      const start = performance.now();
      setResting(-1);
      const step = (now: number) => {
        const t = (now - start) / 1000;
        const { x, v } = springState(RESPONSE, DAMPING, x0, v0, t);
        if (Math.abs(x) < 0.0005 && Math.abs(v) < 0.01) {
          pos.current = to;
          raf.current = 0;
          heading.current = false;
          paintRef.current();
          setResting(to);
          return;
        }
        pos.current = to + x;
        paintRef.current();
        raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    },
    [last, reduceMotion],
  );
  useEffect(() => stop, []);

  // Paint on every geometry change.
  useLayoutEffect(() => {
    paint();
  }, [paint]);
  // A refetched shelf: stay on the focused pack, wherever it now is in the row.
  const synced = useRef(packs);
  useLayoutEffect(() => {
    if (synced.current === packs) return;
    synced.current = packs;
    if (raf.current || drag.current) return;
    pos.current = target.current = reported.current = focusedIndex;
    setCentre(focusedIndex);
    setResting(focusedIndex);
    paintRef.current();
  }, [packs, focusedIndex]);

  const rubber = useCallback((p: number) => (p < 0 ? p * 0.35 : p > last ? last + (p - last) * 0.35 : p), [last]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || slot <= 0) return;
    heading.current = false;
    drag.current = { id: e.pointerId, x0: e.clientX, p0: pos.current, dragging: false, samples: [] };
    dragged.current = false;
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x0;
    if (!g.dragging) {
      if (Math.abs(dx) < DRAG_SLOP) return;
      g.dragging = true;
      dragged.current = true;
      stop();
      g.p0 = pos.current;
      g.x0 = e.clientX;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    // One slot of travel per slot-width of drag, against the drag.
    pos.current = rubber(g.p0 - dx / slot);
    const now = performance.now();
    g.samples.push({ t: now, p: pos.current });
    while (g.samples.length > 2 && now - g.samples[0]!.t > 90) g.samples.shift();
    paint();
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current;
    drag.current = null;
    if (!g || g.id !== e.pointerId || !g.dragging) return;
    const s = g.samples;
    const v = s.length > 1 ? (s[s.length - 1]!.p - s[0]!.p) / Math.max(0.016, (s[s.length - 1]!.t - s[0]!.t) / 1000) : 0;
    settle(Math.round(pos.current + v * PROJECT), v);
  };

  // A horizontal trackpad swipe moves the row; it snaps once the swipe stops.
  useEffect(() => {
    const el = frame.current;
    if (!el || slot <= 0) return;
    let idle = 0;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      stop();
      heading.current = false;
      pos.current = rubber(pos.current + e.deltaX / slot);
      paintRef.current();
      clearTimeout(idle);
      idle = window.setTimeout(() => settle(Math.round(pos.current)), 90);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      clearTimeout(idle);
    };
  }, [slot, settle, rubber]);

  useImperativeHandle(apiRef, () => ({
    go(i: number) {
      const to = Math.max(0, Math.min(last, i));
      heading.current = Math.abs(pos.current - to) > 0.0005;
      reported.current = to;
      setCentre(to);
      onFocus(packs[to]!.id);
      settle(to);
    },
  }));

  const go = (i: number) => {
    settle(i);
    frame.current?.querySelectorAll<HTMLButtonElement>('.pk-box-btn')[Math.max(0, Math.min(last, i))]?.focus({ preventScroll: true });
  };
  // Arrows step; Home and End go to the first and last pack (desktop-09).
  const onKey = (e: KeyboardEvent) => {
    const to = ({ ArrowLeft: target.current - 1, ArrowRight: target.current + 1, Home: 0, End: last } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };

  return (
    <div
      className="pk-carousel pk-desk"
      ref={frame}
      style={{ height: height || undefined }}
      onKeyDown={onKey}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={(e) => {
        // The click that ends a drag isn't a tap on a box.
        if (dragged.current) {
          e.preventDefault();
          e.stopPropagation();
          dragged.current = false;
        }
      }}
    >
      {width > 0 &&
        packs.map((p, i) => {
          const middle = i === centre;
          return (
            <div
              key={p.id}
              className="pk-desk-item"
              ref={(el) => {
                items.current[i] = el;
              }}
              style={{ width: box, height, marginLeft: -box / 2 } as CSSProperties}
            >
              <button
                type="button"
                className="pk-box-btn pressable"
                style={{ width: box, '--box': `${box}px` } as CSSProperties}
                tabIndex={middle ? 0 : -1}
                aria-label={`${p.name}, ${formatMoney(cents(p.priceCents))}${p.status === 'paused' ? ', restocking' : ''}`}
                aria-description={middle ? 'Opens the pack' : 'Shows this pack'}
                data-href={`/packs/${p.slug}`}
                onClick={() => (middle ? onOpen(p) : go(i))}
              >
                <span className="pk-ground" aria-hidden="true" />
                <Box pack={p} rotates={middle && i === resting} />
              </button>
            </div>
          );
        })}
      {packs.length > 1 && (
        <>
          <button type="button" className="pk-carousel-arrow prev" aria-label="Previous pack" disabled={centre === 0} onClick={() => go(target.current - 1)}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" className="pk-carousel-arrow next" aria-label="Next pack" disabled={centre === last} onClick={() => go(target.current + 1)}>
            <ChevronRight size={18} />
          </button>
        </>
      )}
    </div>
  );
}

function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduce, setReduce] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setReduce(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduce;
}
