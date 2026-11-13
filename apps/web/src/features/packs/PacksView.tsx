/**
 * The Packs tab (PacksView.swift): one shelf (For Him or For Her) shown a pack at a time. The
 * pack in the middle is large; its neighbours peek in at the edges, smaller and dimmer. Swipe, or
 * tap a neighbour, to bring it to the middle; tap the middle pack to open it.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { ItemCard, PackAudience, PackSummary } from '../../api/types';
import { useApp } from '../../app/model';
import { PackBox } from '../../art/PackBox';
import { BalancePill } from '../../design/components';
import { ChevronLeft, ChevronRight } from '../../design/icons';
import { cents, formatMoney, formatMoneyCompact } from '../../lib/money';
import { DepositSheet } from '../wallet/DepositSheet';
import { BottleThumb, ErrorState, fragranceName, loadMessage } from './shared';
import { packColors } from './theme';
import './packs.css';

const AUDIENCES: { value: PackAudience; label: string }[] = [
  { value: 'him', label: 'For Him' },
  { value: 'her', label: 'For Her' },
];
const AUDIENCE_KEY = 'packs.audience';
/** The pack in the middle, kept while the tab is open so coming back from a pack lands on it (as the NavigationStack does). */
let rememberedFocus: string | null = null;

/** @AppStorage("packs.audience"), with `?audience=her` as a deep link that also sticks. */
function useAudience(): [PackAudience, (a: PackAudience) => void] {
  const [params, setParams] = useSearchParams();
  const linked = params.get('audience');
  const [audience, setAudienceState] = useState<PackAudience>(() => {
    if (linked === 'him' || linked === 'her') return linked;
    try {
      return localStorage.getItem(AUDIENCE_KEY) === 'her' ? 'her' : 'him';
    } catch {
      return 'him';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(AUDIENCE_KEY, audience);
    } catch {
      // Private mode: the shelf just isn't remembered.
    }
  }, [audience]);
  const setAudience = useCallback(
    (a: PackAudience) => {
      setAudienceState(a);
      // Keep a deep link honest if the page was opened with one.
      if (params.has('audience')) {
        setParams(
          (p) => {
            p.set('audience', a);
            return p;
          },
          { replace: true },
        );
      }
    },
    [params, setParams],
  );
  return [audience, setAudience];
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
  const [audience, setAudience] = useAudience();
  const [focused, setFocusedState] = useState<string | null>(rememberedFocus);
  const setFocused = useCallback((id: string | null) => {
    rememberedFocus = id;
    setFocusedState(id);
  }, []);
  const [addingFunds, setAddingFunds] = useState(false);
  const packs = useQuery({
    queryKey: ['packs'],
    queryFn: async () => (await api.packs()).packs,
  });

  const all = packs.data ?? [];
  const shelf = useMemo(() => all.filter((p) => p.audience === audience), [all, audience]);
  const current = shelf.find((p) => p.id === focused) ?? shelf[0] ?? null;
  const index = current ? shelf.indexOf(current) : 0;

  const pickAudience = (a: PackAudience) => {
    if (a === audience) return;
    // A new shelf starts at its first pack.
    setFocused(null);
    setAudience(a);
  };
  const open = (p: PackSummary) => navigate(`/packs/${p.slug}`);

  return (
    <main className="page pk-shelf-page">
      <ShelfGlow shelf={shelf} current={current} />
      <h1 className="page-title">Packs</h1>
      <div className="page-toolbar pk-toolbar">
        <BalancePill balance={app.balance} onClick={() => setAddingFunds(true)} />
      </div>

      <Segmented value={audience} onChange={pickAudience} />

      {packs.error && all.length === 0 ? (
        <ErrorState message={loadMessage(packs.error)} retry={() => void packs.refetch()} />
      ) : current ? (
        <div className="pk-shelf" key={audience}>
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

/** The page, lit in the colour of the pack in the middle. Cross-fades as the middle changes. */
function ShelfGlow({ shelf, current }: { shelf: PackSummary[]; current: PackSummary | null }) {
  return (
    <div className="pk-glow" aria-hidden="true">
      {shelf.map((p) => {
        const c = packColors(p.tier, p.audience);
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

/** Picker(.segmented): For Him / For Her. */
function Segmented({ value, onChange }: { value: PackAudience; onChange: (a: PackAudience) => void }) {
  const at = AUDIENCES.findIndex((a) => a.value === value);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = AUDIENCES[(at + (e.key === 'ArrowRight' ? 1 : AUDIENCES.length - 1)) % AUDIENCES.length]!;
    onChange(next.value);
    (e.currentTarget.querySelector(`[data-value="${next.value}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div className="pk-segmented" role="radiogroup" aria-label="Shelf" onKeyDown={onKey} style={{ '--seg-at': at } as CSSProperties}>
      <span className="pk-segmented-thumb" aria-hidden="true" />
      {AUDIENCES.map((a) => (
        <button
          key={a.value}
          type="button"
          role="radio"
          data-value={a.value}
          aria-checked={a.value === value}
          tabIndex={a.value === value ? 0 : -1}
          onClick={() => onChange(a.value)}
        >
          {a.label}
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

  /** scrollTransition: scale 1 − 0.38·away, opacity 1 − 0.58·away, lean 4° per slot. */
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
  }, [slot, reach, reduceMotion, packs, onFocus]);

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
        style={{ paddingInline: pad, scrollPaddingInline: pad } as CSSProperties}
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
                    <ShelfBox pack={p} rotates={middle} />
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

/** The box on the shelf. The pack in the middle shows its best bottles in turn (every 2.4 s). */
function ShelfBox({ pack, rotates }: { pack: PackSummary; rotates: boolean }) {
  const heroes = useMemo(() => pack.topItems.filter((i) => i.imageUrl), [pack.topItems]);
  const at = useCycle(heroes.length, rotates);
  const front: ItemCard | null = (rotates ? heroes[at] : heroes[0]) ?? pack.topItems[0] ?? null;
  return (
    <span className="pk-box" data-paused={pack.status === 'paused' || undefined}>
      <PackBox pack={pack} front={front} style={{ width: '100%' }} />
    </span>
  );
}

function useCycle(count: number, active: boolean): number {
  const [at, setAt] = useState(0);
  useEffect(() => {
    setAt(0);
    if (!active || count < 2) return;
    const t = setInterval(() => setAt((i) => (i + 1) % count), 2400);
    return () => clearInterval(t);
  }, [count, active]);
  return at;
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

/** Under the shelf: the middle pack's name and price, where it sits on the shelf, and its best bottles. */
function PackShelfInfo({ pack, index, count, onOpen }: { pack: PackSummary; index: number; count: number; onOpen: () => void }) {
  const price = cents(pack.priceCents);
  return (
    <div className="pk-info">
      <button
        type="button"
        className="pk-info-head pressable"
        key={pack.id}
        onClick={onOpen}
        aria-label={`${pack.name}, ${formatMoney(price)}`}
        aria-description="Opens the pack"
      >
        {pack.status === 'paused' && <span className="pk-restocking">Restocking</span>}
        <FitText className="pk-info-name">{pack.name}</FitText>
        <span className="pk-info-price">{formatMoneyCompact(price)}</span>
      </button>
      <PageDots count={count} index={index} />
      <TopPulls pack={pack} key={`top-${pack.id}`} />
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
                <span className="pk-top-name">{fragranceName(item)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
