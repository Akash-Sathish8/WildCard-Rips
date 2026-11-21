/**
 * The Packs tab (PacksView.swift): one shelf (For Him or For Her) shown a pack at a time. The
 * pack in the middle is large; its neighbours peek in at the edges, smaller and dimmer. Swipe, or
 * tap a neighbour, to bring it to the middle; tap the middle pack to open it.
 */
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { ItemCard, PackSummary } from '../../api/types';
import { shelfKey, shelvesFor, usePacks, type Shelf } from '../../lib/categories';
import { useApp } from '../../app/model';
import { PackBox } from '../../art/PackBox';
import { BalancePill } from '../../design/components';
import { ChevronLeft, ChevronRight } from '../../design/icons';
import { cents, formatMoney, formatMoneyCompact } from '../../lib/money';
import { DepositSheet } from '../wallet/DepositSheet';
import { BottleThumb, ErrorState, loadMessage } from './shared';
import { packColors } from './theme';
import './packs.css';

const SHELF_KEY = 'packs.shelf';
/** Before shelves came from categories, the tab was "him" or "her" under this key (and ?audience=). */
const LEGACY_KEY = 'packs.audience';
/** The pack in the middle, kept while the tab is open so coming back from a pack lands on it (as the NavigationStack does). */
let rememberedFocus: string | null = null;

const legacyShelf = (audience: string | null) => (audience === 'him' || audience === 'her' ? `fragrances:${audience}` : null);

/**
 * The picked shelf (`${categoryId}:${shelfId}`), remembered like @AppStorage("packs.shelf"), with
 * `?shelf=fragrances:her` (or the older `?audience=her`) as a deep link that also sticks. Null
 * until something was picked: the first shelf then.
 */
function useShelfKey(): [string | null, (key: string) => void] {
  const [params, setParams] = useSearchParams();
  const linked = params.get('shelf') ?? legacyShelf(params.get('audience'));
  const [key, setKeyState] = useState<string | null>(() => {
    if (linked) return linked;
    try {
      return localStorage.getItem(SHELF_KEY) ?? legacyShelf(localStorage.getItem(LEGACY_KEY));
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (!key) return;
    try {
      localStorage.setItem(SHELF_KEY, key);
    } catch {
      // Private mode: the shelf just isn't remembered.
    }
  }, [key]);
  const setKey = useCallback(
    (k: string) => {
      setKeyState(k);
      // Keep a deep link honest if the page was opened with one.
      if (params.has('shelf') || params.has('audience')) {
        setParams(
          (p) => {
            p.delete('audience');
            p.set('shelf', k);
            return p;
          },
          { replace: true },
        );
      }
    },
    [params, setParams],
  );
  return [key, setKey];
}

function useWide(): boolean {
  const query = '(min-width: 768px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

export default function PacksView() {
  const app = useApp();
  const navigate = useNavigate();
  const [picked, setPicked] = useShelfKey();
  const [focused, setFocusedState] = useState<string | null>(rememberedFocus);
  const setFocused = useCallback((id: string | null) => {
    rememberedFocus = id;
    // Mid-swipe: rendered as a transition, so it yields to the frames of the swipe.
    startTransition(() => setFocusedState(id));
  }, []);
  const [addingFunds, setAddingFunds] = useState(false);
  const packs = usePacks();

  const all = useMemo(() => packs.data?.packs ?? [], [packs.data]);
  const tabs = useMemo(() => shelvesFor(packs.data?.categories ?? [], all), [packs.data, all]);
  const tab = tabs.find((t) => t.key === picked) ?? tabs[0] ?? null;
  const shelf = useMemo(() => (tab ? all.filter((p) => shelfKey(p) === tab.key) : []), [all, tab]);
  const current = shelf.find((p) => p.id === focused) ?? shelf[0] ?? null;
  const index = current ? shelf.indexOf(current) : 0;

  const pickShelf = (key: string) => {
    if (key === tab?.key) return;
    // A new shelf starts at its first pack.
    setFocused(null);
    setPicked(key);
  };
  const open = (p: PackSummary) => navigate(`/packs/${p.slug}`);

  return (
    <main className="page pk-shelf-page">
      <ShelfGlow shelf={all} current={current} />
      <h1 className="page-title">Packs</h1>
      <div className="page-toolbar pk-toolbar">
        <BalancePill balance={app.balance} onClick={() => setAddingFunds(true)} />
      </div>

      {tabs.length > 1 && tab ? <Segmented tabs={tabs} value={tab.key} onChange={pickShelf} /> : null}

      {packs.error && all.length === 0 ? (
        <ErrorState message={loadMessage(packs.error)} retry={() => void packs.refetch()} />
      ) : current ? (
        <div className="pk-shelf" key={tab?.key}>
          <PackCarousel packs={shelf} focused={current.id} onFocus={setFocused} onOpen={open} />
          <PackShelfInfo pack={current} index={index} count={shelf.length} onOpen={() => open(current)} />
        </div>
      ) : packs.isPending ? (
        <div className="pk-loading" aria-busy="true">
          <span className="spinner tertiary" aria-label="Loading" />
        </div>
      ) : null}

      <DepositSheet open={addingFunds} onClose={() => setAddingFunds(false)} />
    </main>
  );
}

/**
 * The page, lit in the colour of the pack in the middle. Cross-fades as the middle changes, and
 * between shelves too: every pack has its layer, lit or not.
 */
function ShelfGlow({ shelf, current }: { shelf: PackSummary[]; current: PackSummary | null }) {
  return (
    <div className="pk-glow" aria-hidden="true">
      {shelf.map((p) => {
        const c = packColors(p.tier, p.palette);
        return (
          <div
            key={p.id}
            className="pk-glow-layer"
            data-on={p.id === current?.id || undefined}
            style={
              {
                '--g-light': rgbTriplet(c.light),
                '--g-base': rgbTriplet(c.base),
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}

function rgbTriplet(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** Picker(.segmented): the shelves (For Him / For Her, or one per category). */
function Segmented({ tabs, value, onChange }: { tabs: Shelf[]; value: string; onChange: (key: string) => void }) {
  const at = Math.max(0, tabs.findIndex((t) => t.key === value));
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = tabs[(at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]!;
    onChange(next.key);
    (e.currentTarget.querySelector(`[data-value="${CSS.escape(next.key)}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div className="pk-segmented" role="radiogroup" aria-label="Shelf" onKeyDown={onKey} style={{ '--seg-at': at, '--seg-n': tabs.length } as CSSProperties}>
      <span className="pk-segmented-thumb" aria-hidden="true" />
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="radio"
          data-value={t.key}
          aria-checked={t.key === value}
          tabIndex={t.key === value ? 0 : -1}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Measures an element's width. */
function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/**
 * PackCarousel: the packs side by side, snapping a pack at a time. Each pack gets half the width
 * on a phone (a fifth or a third on wide screens), so its neighbours show at the edges; the
 * ones either side sit smaller and dimmer, leaning away.
 */
function PackCarousel({
  packs,
  focused,
  onFocus,
  onOpen,
}: {
  packs: PackSummary[];
  focused: string;
  onFocus: (id: string) => void;
  onOpen: (p: PackSummary) => void;
}) {
  const wide = useWide();
  const [frame, width] = useWidth<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  const reduceMotion = useReducedMotion();

  // Geometry (PacksView.swift: slot = width * 0.5, box = min(width * 0.54, 250), height = width / 1.3).
  const slot = wide ? width / (width >= 960 ? 5 : 3) : width * 0.5;
  const box = Math.min(wide ? slot * 1.08 : width * 0.54, 250);
  const height = wide ? (box / 0.8) * 1.14 : width / 1.3;
  /** How many slots away a pack is fully shrunk: 1 on phones, 2 when five show. */
  const reach = wide && width >= 960 ? 2 : 1;
  const focusedIndex = Math.max(
    0,
    packs.findIndex((p) => p.id === focused),
  );
  const focusedRef = useRef(focusedIndex);
  focusedRef.current = focusedIndex;
  /**
   * The pack the shelf has come to rest on. The middle box's rotating bottles (a redraw of two
   * boxes when they swap roles) wait for it, rather than landing halfway through a swipe.
   */
  const [restingIndex, setRestingIndex] = useState(focusedIndex);
  const restTimer = useRef(0);
  useEffect(() => () => clearTimeout(restTimer.current), []);

  /**
   * scrollTransition: scale 1 − 0.38·away, opacity 1 − 0.58·away, lean 4° per slot. Where the
   * browser has scroll-driven animations, packs.css does the same on the compositor, in step with
   * the finger, and overrides these values; they stay as the fallback underneath (and for a
   * screenshot taken with animations off).
   */
  const paint = useCallback(() => {
    const el = scroller.current;
    if (!el || slot <= 0) return;
    const pos = el.scrollLeft / slot;
    slots.current.forEach((s, i) => {
      if (!s) return;
      const phase = Math.max(-1, Math.min(1, (i - pos) / reach));
      const away = Math.abs(phase);
      s.style.transform = `scale(${1 - 0.38 * away}) rotate(${reduceMotion ? 0 : phase * 4}deg)`;
      s.style.opacity = String(1 - 0.58 * away);
    });
    const nearest = Math.max(0, Math.min(packs.length - 1, Math.round(pos)));
    if (nearest !== focusedRef.current) {
      focusedRef.current = nearest;
      onFocus(packs[nearest]!.id);
    }
    clearTimeout(restTimer.current);
    if (Math.abs(pos - nearest) < 0.01) setRestingIndex(nearest);
    else restTimer.current = window.setTimeout(paintRef.current, 140);
  }, [slot, reach, reduceMotion, packs, onFocus]);
  const paintRef = useRef(paint);
  paintRef.current = paint;

  // Start (and stay, across resizes) on the focused pack.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || slot <= 0) return;
    el.scrollLeft = focusedRef.current * slot;
    paint();
  }, [slot]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          paint();
        });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [paint]);

  const scrollTo = (i: number) => {
    scroller.current?.scrollTo({
      left: i * slot,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = Math.max(0, Math.min(packs.length - 1, focusedIndex + (e.key === 'ArrowRight' ? 1 : -1)));
    scrollTo(next);
    scroller.current?.querySelectorAll<HTMLButtonElement>('.pk-box-btn')[next]?.focus({ preventScroll: true });
  };

  const pad = Math.max(0, (width - slot) / 2);
  return (
    <div className="pk-carousel" ref={frame} style={{ height: height || undefined }}>
      <div
        className="pk-carousel-scroll"
        ref={scroller}
        onKeyDown={onKey}
        style={{ paddingInline: pad, scrollPaddingInline: pad, '--fx-reach': `${reach * slot}px` } as CSSProperties}
      >
        {width > 0 &&
          packs.map((p, i) => {
            const middle = i === focusedIndex;
            return (
              <div key={p.id} className="pk-slot" style={{ width: slot, height }}>
                <div
                  className="pk-slot-fx"
                  ref={(el) => {
                    slots.current[i] = el;
                  }}
                  style={{ zIndex: middle ? 1 : 0 }}
                >
                  <button
                    type="button"
                    className="pk-box-btn pressable"
                    style={{ width: box, '--box': `${box}px` } as CSSProperties}
                    tabIndex={middle ? 0 : -1}
                    aria-label={`${p.name}, ${formatMoney(cents(p.priceCents))}${p.status === 'paused' ? ', restocking' : ''}`}
                    aria-description={middle ? 'Opens the pack' : 'Shows this pack'}
                    onClick={() => (middle ? onOpen(p) : scrollTo(i))}
                  >
                    <span className="pk-ground" aria-hidden="true" />
                    <ShelfBox pack={p} rotates={middle && i === restingIndex} />
                  </button>
                </div>
              </div>
            );
          })}
      </div>
      {wide && packs.length > 1 && (
        <>
          <button
            type="button"
            className="pk-carousel-arrow prev"
            aria-label="Previous pack"
            disabled={focusedIndex === 0}
            onClick={() => scrollTo(focusedIndex - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="pk-carousel-arrow next"
            aria-label="Next pack"
            disabled={focusedIndex === packs.length - 1}
            onClick={() => scrollTo(focusedIndex + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}
    </div>
  );
}

/**
 * The box on the shelf. The pack in the middle shows its best bottles in turn (every 2.4 s),
 * crossfading in the window over a box drawn once (PackBox's rotating hero), not redrawn per bottle.
 */
const ShelfBox = memo(function ShelfBox({ pack, rotates }: { pack: PackSummary; rotates: boolean }) {
  const heroes = useMemo(() => pack.topItems.filter((i) => i.imageUrl), [pack.topItems]);
  const front: ItemCard | null = heroes[0] ?? pack.topItems[0] ?? null;
  return (
    <span className="pk-box" data-paused={pack.status === 'paused' || undefined}>
      <PackBox pack={pack} front={front} heroes={heroes} rotatesHero={rotates} style={{ width: '100%' }} />
    </span>
  );
});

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

/** Under the shelf: the middle pack's name and price, where it sits on the shelf, and its best bottles. */
function PackShelfInfo({ pack, index, count, onOpen }: { pack: PackSummary; index: number; count: number; onOpen: () => void }) {
  const price = cents(pack.priceCents);
  return (
    <div className="pk-info">
      <Crossfade id={pack.id} className="pk-xfade-head">
        <button
          type="button"
          className="pk-info-head pressable"
          onClick={onOpen}
          aria-label={`${pack.name}, ${formatMoney(price)}`}
          aria-description="Opens the pack"
        >
          {pack.status === 'paused' && <span className="pk-restocking">Restocking</span>}
          <FitText className="pk-info-name">{pack.name}</FitText>
          <span className="pk-info-price">{formatMoneyCompact(price)}</span>
        </button>
      </Crossfade>
      <PageDots count={count} index={index} />
      <Crossfade id={pack.id} className="pk-xfade-top">
        <TopPulls pack={pack} />
      </Crossfade>
    </div>
  );
}

/**
 * Changes its content with a cross-fade (`.id(pack.id).transition(.opacity)`): the outgoing copy
 * fades out over the incoming one, in the same place, instead of vanishing as it's replaced.
 */
function Crossfade({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const [shown, setShown] = useState<{ id: string; node: ReactNode }>({ id, node: children });
  const [leaving, setLeaving] = useState<{ id: string; node: ReactNode }[]>([]);
  if (id !== shown.id) {
    setLeaving((l) => [...l.filter((x) => x.id !== id && x.id !== shown.id), shown]);
    setShown({ id, node: children });
  }
  const drop = (gone: string) => setLeaving((l) => l.filter((x) => x.id !== gone));
  // One keyed list: the current copy keeps its state as it becomes the outgoing one.
  return (
    <div className={`pk-xfade ${className}`}>
      {[
        ...leaving
          .filter((l) => l.id !== id)
          .map((l) => (
            <div
              key={l.id}
              className="pk-xfade-out"
              inert
              aria-hidden="true"
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget) drop(l.id);
              }}
            >
              {l.node}
            </div>
          )),
        <div key={id} className="pk-xfade-in">
          {children}
        </div>,
      ]}
    </div>
  );
}

/** One line; shrinks to 70% before it would overflow (lineLimit(1).minimumScaleFactor(0.7)). */
function FitText({ children, className }: { children: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.fontSize = '';
    const parent = el.parentElement;
    if (!parent) return;
    const room = parent.clientWidth;
    const need = el.scrollWidth;
    if (need > room && room > 0) {
      const base = parseFloat(getComputedStyle(el).fontSize);
      el.style.fontSize = `${Math.max(0.7, room / need) * base}px`;
    }
  }, [children]);
  return (
    <span ref={ref} className={className}>
      {children}
    </span>
  );
}

/** Which pack of the shelf is in the middle. Screen readers read the packs themselves instead. */
function PageDots({ count, index }: { count: number; index: number }) {
  return (
    <div className="pk-dots" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} data-on={i === index || undefined} />
      ))}
    </div>
  );
}

/** The pack's three most valuable bottles. */
function TopPulls({ pack }: { pack: PackSummary }) {
  return (
    <section className="pk-top">
      <h2 className="eyebrow">Top pulls</h2>
      <ul>
        {pack.topItems.slice(0, 3).map((item) => {
          const value = cents(item.fmvCents);
          return (
            <li key={item.id} aria-label={`${item.title}, ${formatMoney(value)}`}>
              <BottleThumb item={item} />
              <span className="pk-top-text" aria-hidden="true">
                <span className="pk-top-value">{formatMoneyCompact(value)}</span>
                <span className="pk-top-name">{item.display.name}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
