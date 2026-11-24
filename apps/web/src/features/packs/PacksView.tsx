/**
 * The Packs tab (PacksView.swift): one shelf (For Him or For Her) shown a pack at a time. The
 * pack in the middle is large; its neighbours peek in at the edges, smaller and dimmer. Swipe, or
 * tap a neighbour, to bring it to the middle; tap the middle pack to open it.
 *
 * For Her is the vanity look (lib/look.ts, Vanity.tsx): the packs are bottles on a mirrored glass
 * shelf, with a picker of every pack under it (in place of the page dots) and the middle pack's
 * name, what it is, and its price as the way in.
 */
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useImperativeHandle,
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
import { shelfGroups, shelfKey, shelvesFor, usePacks } from '../../lib/categories';
import { changeLook, isVanity, usePackLook } from '../../lib/look';
import { Segmented } from './Segmented';
import { VaultView } from './VaultView';
import { DeskCarousel } from './DeskCarousel';
import { useApp } from '../../app/model';
import { PackBox } from '../../art/PackBox';
import { BalancePill, SecondaryButton } from '../../design/components';
import { ChevronLeft, ChevronRight } from '../../design/icons';
import { cents, formatMoney, formatMoneyCompact } from '../../lib/money';
import { ItemVisual } from '../../art/ItemVisual';
import { DepositSheet } from '../wallet/DepositSheet';
import { BottleThumb, ErrorState, NoPacks, loadMessage } from './shared';
import { packColors, tierClass, tierNumeral } from './theme';
import { featuredBottles, VanityShelfBack, VanitySlot, vanityGeometry } from './Vanity';
import './packs.css';

const SHELF_KEY = 'packs.shelf';
/** The Vault tab's key in `packs.shelf`, and the unisex shelf id it folds in. */
const VAULT = 'vault';
/** The category last picked on each shared shelf (packs.category.her = "makeup:her"). */
const categoryKey = (group: string) => `packs.category.${group}`;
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
  // The top switch is one tab per shelf (For Him, For Her); a shelf several categories share
  // gets a category row under it (Fragrances, Makeup, Bags). The unisex Vault shelf folds into the
  // Vault tab, which holds every pack (behind the `vault` flag).
  const allGroups = useMemo(() => shelfGroups(tabs), [tabs]);
  const groups = useMemo(() => allGroups.filter((g) => g.id !== VAULT), [allGroups]);
  const vaultOn = !!packs.data?.features?.vault || allGroups.length > groups.length;
  const inVault = vaultOn && picked === VAULT;
  const tab = inVault ? null : (tabs.find((t) => t.key === picked && !t.key.endsWith(`:${VAULT}`)) ?? groups[0]?.tabs[0] ?? null);
  const group = groups.find((g) => g.tabs.some((t) => t.key === tab?.key)) ?? null;
  useEffect(() => {
    if (!group || group.tabs.length < 2 || !tab) return;
    try {
      localStorage.setItem(categoryKey(group.id), tab.key);
    } catch {
      // Private mode: not remembered.
    }
  }, [group, tab]);
  const pickGroup = (id: string) => {
    if (id === VAULT) {
      if (inVault) return;
      changeLook('dark', () => setPicked(VAULT));
      return;
    }
    const g = groups.find((x) => x.id === id);
    if (!g || (g === group && !inVault)) return;
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(categoryKey(g.id));
    } catch {
      remembered = null;
    }
    pickShelf((g.tabs.find((t) => t.key === remembered) ?? g.tabs[0]!).key);
  };
  const shelf = useMemo(() => (tab ? all.filter((p) => shelfKey(p) === tab.key) : []), [all, tab]);
  const current = shelf.find((p) => p.id === focused) ?? shelf[0] ?? null;
  const index = current ? shelf.indexOf(current) : 0;
  // For Her turns the tab to the vanity look; For Him stays the brand's dark.
  usePackLook(inVault ? undefined : shelf[0]?.palette);
  const vanity = !inVault && isVanity(shelf[0]?.palette);
  const carousel = useRef<CarouselApi | null>(null);
  // For Her: each pack's own bottle on the shelf, the picker and the mirror (no two alike).
  const featured = useMemo(() => featuredBottles(shelf), [shelf]);

  const pickShelf = (key: string) => {
    if (key === tab?.key && !inVault) return;
    const next = all.find((p) => shelfKey(p) === key);
    // The old shelf cross-fades into the new one when the look changes with it.
    changeLook(isVanity(next?.palette) ? 'vanity' : 'dark', () => {
      // A new shelf starts at its first pack.
      setFocused(null);
      setPicked(key);
    });
  };
  const open = (p: PackSummary) => navigate(`/packs/${p.slug}`);

  return (
    <main className="page pk-shelf-page">
      <ShelfGlow shelf={all} current={current} />
      <h1 className="page-title">Packs</h1>
      <div className="page-toolbar pk-toolbar">
        <BalancePill balance={app.balance} onClick={() => setAddingFunds(true)} />
      </div>

      {groups.length + (vaultOn ? 1 : 0) > 1 && (group || inVault) ? (
        <Segmented
          tabs={[...groups.map((g) => ({ key: g.id, label: g.label })), ...(vaultOn ? [{ key: VAULT, label: 'Vault' }] : [])]}
          value={inVault ? VAULT : group!.id}
          onChange={pickGroup}
          label="Shelf"
        />
      ) : null}
      {!inVault && group && group.tabs.length > 1 && tab ? (
        <Segmented className="pk-categories" tabs={group.tabs.map((t) => ({ key: t.key, label: t.category }))} value={tab.key} onChange={pickShelf} label="Category" />
      ) : null}

      {inVault ? (
        <VaultView packs={all} categories={packs.data?.categories ?? []} />
      ) : packs.error && all.length === 0 ? (
        <ErrorState message={loadMessage(packs.error)} retry={() => void packs.refetch()} />
      ) : current ? (
        <div className={vanity ? 'pk-shelf vn-shelf' : 'pk-shelf'} key={tab?.key}>
          <PackCarousel packs={shelf} focused={current.id} onFocus={setFocused} onOpen={open} variant={vanity ? 'vanity' : 'box'} featured={featured} apiRef={carousel} />
          {vanity ? (
            <>
              <VanityPicker packs={shelf} featured={featured} index={index} onPick={(i) => (carousel.current ? carousel.current.go(i) : setFocused(shelf[i]!.id))} />
              <VanityShelfInfo pack={current} onOpen={() => open(current)} />
            </>
          ) : (
            <PackShelfInfo pack={current} index={index} count={shelf.length} onOpen={() => open(current)} />
          )}
        </div>
      ) : packs.isPending ? (
        <div className="pk-loading" aria-busy="true">
          <span className="spinner tertiary" role="status" aria-label="Loading" />
        </div>
      ) : packs.isSuccess && all.length === 0 ? (
        <NoPacks />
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

/** What the shelf's picker drives: bring pack `i` to the middle. */
export interface CarouselApi {
  go: (i: number) => void;
}

interface CarouselProps {
  packs: PackSummary[];
  focused: string;
  onFocus: (id: string) => void;
  onOpen: (p: PackSummary) => void;
  /** Boxes (For Him), or bottles on the vanity's glass shelf (For Her). */
  variant: 'box' | 'vanity';
  /** The vanity's featured bottle for each pack id (featuredBottles). */
  featured: Map<string, ItemCard | null>;
  apiRef: RefObject<CarouselApi | null>;
}

/** PackCarousel: native scroll-snap on phones, a transform-driven row on wide screens (DeskCarousel). */
function PackCarousel(props: CarouselProps) {
  return useWide() ? <DeskCarousel {...props} Box={ShelfBox} /> : <PhoneCarousel {...props} />;
}

/**
 * The phone carousel: the packs side by side, snapping a pack at a time. Each pack gets half the
 * width, so its neighbours show at the edges; the ones either side sit smaller and dimmer, leaning away.
 */
function PhoneCarousel({ packs, focused, onFocus, onOpen, variant, featured, apiRef }: CarouselProps) {
  const wide = useWide();
  const [frame, width] = useWidth<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  const reduceMotion = useReducedMotion();
  const vanity = variant === 'vanity';

  // Geometry (PacksView.swift: slot = width * 0.5, box = min(width * 0.54, 250), height = width / 1.3).
  // The vanity's bottles are narrower than boxes: closer together, so both neighbours stand in view.
  const geo = vanityGeometry(width, false);
  const slot = vanity ? width * 0.36 : wide ? width / (width >= 960 ? 5 : 3) : width * 0.5;
  const box = Math.min(wide ? slot * 1.08 : width * 0.54, 250);
  const height = vanity ? geo.height : wide ? (box / 0.8) * 1.14 : width / 1.3;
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
   * The pack the picker sent the shelf to: until the shelf gets there, the packs it glides past
   * don't take the middle (the picker's ring goes straight to its pick). A touch takes over.
   */
  const heading = useRef<number | null>(null);
  const headingTimer = useRef(0);
  useEffect(() => () => clearTimeout(headingTimer.current), []);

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
      // Bottles stand up straight on the shelf; boxes lean away.
      s.style.transform = `scale(${1 - 0.38 * away}) rotate(${reduceMotion || vanity ? 0 : phase * 4}deg)`;
      s.style.opacity = String(1 - (vanity ? 0.55 : 0.58) * away);
    });
    const nearest = Math.max(0, Math.min(packs.length - 1, Math.round(pos)));
    if (heading.current !== null) {
      if (nearest === heading.current && Math.abs(pos - nearest) < 0.01) heading.current = null;
    } else if (nearest !== focusedRef.current) {
      focusedRef.current = nearest;
      onFocus(packs[nearest]!.id);
    }
    clearTimeout(restTimer.current);
    if (Math.abs(pos - nearest) < 0.01) setRestingIndex(nearest);
    else restTimer.current = window.setTimeout(paintRef.current, 140);
  }, [slot, reach, reduceMotion, vanity, packs, onFocus]);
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
    // A finger on the shelf takes over from the picker.
    const takeOver = () => {
      heading.current = null;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('pointerdown', takeOver, { passive: true });
    el.addEventListener('wheel', takeOver, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('pointerdown', takeOver);
      el.removeEventListener('wheel', takeOver);
      cancelAnimationFrame(raf);
    };
  }, [paint]);

  const scrollTo = (i: number) => {
    scroller.current?.scrollTo({
      left: i * slot,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  useImperativeHandle(apiRef, () => ({
    go(i: number) {
      const el = scroller.current;
      const to = Math.max(0, Math.min(packs.length - 1, i));
      if (!el || slot <= 0) return;
      if (Math.abs(el.scrollLeft / slot - to) >= 0.01) {
        heading.current = to;
        clearTimeout(headingTimer.current);
        headingTimer.current = window.setTimeout(() => {
          heading.current = null;
          paintRef.current();
        }, 1500);
      }
      focusedRef.current = to;
      onFocus(packs[to]!.id);
      scrollTo(to);
    },
  }));

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = Math.max(0, Math.min(packs.length - 1, focusedIndex + (e.key === 'ArrowRight' ? 1 : -1)));
    scrollTo(next);
    scroller.current?.querySelectorAll<HTMLButtonElement>('.pk-box-btn')[next]?.focus({ preventScroll: true });
  };

  const pad = Math.max(0, (width - slot) / 2);
  return (
    <div
      className={vanity ? 'pk-carousel vn-stage' : 'pk-carousel'}
      ref={frame}
      style={{ height: height || undefined, ...(vanity ? { '--plank': `${geo.plank}px`, '--bottle': `${geo.bottle}px` } : null) } as CSSProperties}
    >
      {vanity && <VanityShelfBack />}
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
                  {vanity ? (
                    <VanitySlot pack={p} front={featured.get(p.id) ?? null} width={slot * 0.9} bottle={geo.bottle} top={geo.top} middle={middle} onClick={() => (middle ? onOpen(p) : scrollTo(i))} />
                  ) : (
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
                  )}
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
          <FitText className={`pk-info-name ${tierClass(pack.tier)}`}>{pack.name}</FitText>
          <span className="pk-info-price">{formatMoney(price)}</span>
        </button>
        {/* The visible way in, besides tapping the box or its name. */}
        <SecondaryButton compact type="button" className="pk-view-pack" onClick={onOpen} aria-label={`View pack, ${pack.name}`}>
          View pack
        </SecondaryButton>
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
                <span className="pk-top-name">{item.display.name}</span>
                <span className="pk-top-value">{formatMoney(value)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The vanity shelf's picker: every pack as a tile (its bottle, tier mark and price). The ring
 * slides to the pack in the middle; a tap brings that pack there.
 */
function VanityPicker({ packs, featured, index, onPick }: { packs: PackSummary[]; featured: Map<string, ItemCard | null>; index: number; onPick: (i: number) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  // The ring sits over the picked tile, measured, so it fits any count of tiles and any width.
  const place = useCallback(() => {
    const tile = row.current?.children[index + 1] as HTMLElement | undefined;
    const r = ring.current;
    if (!tile || !r) return;
    r.style.width = `${tile.offsetWidth}px`;
    r.style.height = `${tile.offsetHeight}px`;
    r.style.transform = `translate(${tile.offsetLeft}px, ${tile.offsetTop}px)`;
  }, [index]);
  useLayoutEffect(place, [place]);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = ring.current;
      // A resize jumps; only a change of pick slides.
      if (r) r.style.transition = 'none';
      place();
      void r?.offsetWidth;
      if (r) r.style.transition = '';
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [place]);
  return (
    <div className="vn-picker" ref={row} role="group" aria-label="Packs" style={{ '--n': packs.length } as CSSProperties}>
      <span className="vn-picker-ring" ref={ring} aria-hidden="true" />
      {packs.map((p, i) => {
        const price = cents(p.priceCents);
        const front = featured.get(p.id) ?? null;
        return (
          <button
            key={p.id}
            type="button"
            className="vn-tile pressable"
            data-on={i === index || undefined}
            aria-pressed={i === index}
            onClick={() => onPick(i)}
          >
            <span className="vn-tile-art" aria-hidden="true">
              {front ? <ItemVisual item={front} style={{ position: 'absolute', inset: 0 }} /> : null}
            </span>
            {/* Read as "Deuce, 2 · $15": the name, then what the tile shows. */}
            <span className="visually-hidden">{p.name}, </span>
            <span className="vn-tile-label">
              {tierNumeral(p.tier)} · {formatMoneyCompact(price)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Under the vanity picker: the middle pack's name and what it is, its price (the way in), and its best bottles. */
function VanityShelfInfo({ pack, onOpen }: { pack: PackSummary; onOpen: () => void }) {
  const price = cents(pack.priceCents);
  return (
    <div className="pk-info vn-info">
      <Crossfade id={pack.id} className="vn-xfade-head">
        <div className="vn-head">
          <div className="vn-head-text">
            {pack.status === 'paused' && <span className="pk-restocking">Restocking</span>}
            <h2 className="vn-name-line">
              <FitText className={`vn-name ${tierClass(pack.tier)}`}>{pack.name}</FitText>
            </h2>
            {pack.description && <p className="vn-desc">{pack.description}</p>}
          </div>
          <button type="button" className="vn-open pressable" onClick={onOpen} aria-label={`View pack, ${pack.name}, ${formatMoney(price)}`}>
            <span>{formatMoney(price)}</span>
            <ChevronRight size={14} />
          </button>
        </div>
      </Crossfade>
      <Crossfade id={pack.id} className="pk-xfade-top">
        <TopPulls pack={pack} />
      </Crossfade>
    </div>
  );
}
