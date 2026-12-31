/**
 * The Packs tab (PacksView.swift): one shelf (For Him or For Her) shown a pack at a time. The
 * pack in the middle is large; its neighbours peek in at the edges, smaller and dimmer. Swipe, or
 * tap a neighbour, to bring it to the middle; tap the middle pack to open it.
 *
 * For Her is the vanity look (lib/look.ts): the page turns blush and the same boxes are drawn in
 * the vanity colours (art/packTheme.ts vanityTheme).
 */
import {
  createRef,
  Suspense,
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
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { modelOf, stillOf } from '../../art/items3d';
import { useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { ItemCard, PackSummary } from '../../api/types';
import { EVERYONE, packsOn, shelfGroups, shelfKey, shelvesFor, usePacks } from '../../lib/categories';
import { fullItemLabel, itemLabel } from '../../lib/itemLabel';
import { holdBackPrefetch } from '../../lib/network';
import { changeLook, isVanity, usePackLook } from '../../lib/look';
import { Segmented } from './Segmented';
import { prewarmVault, useVaultCategory, VaultView } from './VaultView';
import { DeskCarousel } from './DeskCarousel';
import { PackBox } from '../../art/PackBox';
import { PrimaryButton, SecondaryButton } from '../../design/components';
import { AccountPill } from '../auth/AccountGate';
import { HowItWorksSheet, preloadHowItWorks } from '../onboarding/HowItWorksSheet';
import { EarlyPage } from '../../app/EarlyPage';
import { useApp } from '../../app/model';
import { lazyRetry } from '../../app/recovery';
import { BookmarkIcon, ChevronLeft, ChevronRight } from '../../design/icons';
import { cents, formatMoney, oneInShort } from '../../lib/money';
import { productKey } from './pool';
import { useWants } from './wants';
import { BottleThumb, ErrorState, NoPacks, loadMessage, rememberPackFocus, rememberedPackFocus } from './shared';
import { packColors, tierClass } from './theme';
import { loadImage, useReducedMotion } from '../../art/images';
import { navTransition } from '../../lib/navTransition';
import { packsToPrefetch, prefetchPackDetails } from './prefetch';
import { onHome, takeHome } from '../../lib/home';
import { SHORT_SCREEN, shelfHeight, smallViewportHeight, tightScreen, useSmallViewportHeight } from '../../design/viewport';
import './packs.css';

// Not needed to draw the shelf: fetched once it is up.
const DepositSheet = lazyRetry(() => import('../wallet/DepositSheet').then((m) => ({ default: m.DepositSheet })));

const SHELF_KEY = 'packs.shelf';
/** The Vault tab's key in `packs.shelf`, and the unisex shelf id it folds in. */
const VAULT = EVERYONE;
/** The category last picked on each shared shelf (packs.category.her = "makeup:her"). */
const categoryKey = (group: string) => `packs.category.${group}`;
/** Before shelves came from categories, the tab was "him" or "her" under this key (and ?audience=). */
const LEGACY_KEY = 'packs.audience';

const legacyShelf = (audience: string | null) => (audience === 'him' || audience === 'her' ? `fragrances:${audience}` : null);

/**
 * The picked shelf (`${categoryId}:${shelfId}`), remembered like @AppStorage("packs.shelf"), with
 * `?shelf=fragrances:her` (or the older `?audience=her`) as a deep link that also sticks. Null
 * until something was picked: the first shelf then.
 */
function useShelfKey(home: boolean): [string | null, (key: string) => void] {
  const [params, setParams] = useSearchParams();
  const linked = params.get('shelf') ?? legacyShelf(params.get('audience'));
  const [key, setKeyState] = useState<string | null>(() => {
    if (linked) return linked;
    // Sent home by the logo: the first shelf.
    if (home) return null;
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

/** At most this tall (100svh) on a wide screen: a phone on its side. */
const LANDSCAPE_HEIGHT = 520;

/** A small phone on its side (packs.css, data-side). 560px: an upright phone with its keyboard up also counts as landscape. */
const SMALL_ON_ITS_SIDE = '(orientation: landscape) and (max-height: 520px) and (min-width: 560px) and (max-width: 767px)';
const useSmallOnItsSide = () => useMedia(SMALL_ON_ITS_SIDE);

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatches(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return matches;
}
const useWide = () => useMedia('(min-width: 768px)');

export default function PacksView() {
  const navigate = useNavigate();
  // The logo sent the visitor here: start at the start, not on the remembered shelf and pack.
  const [arrivedHome] = useState(takeHome);
  const [picked, setPicked] = useShelfKey(arrivedHome);
  const [focused, setFocusedState] = useState<string | null>(() => {
    // Coming back from a pack lands on it (as the NavigationStack does); the logo starts over.
    if (arrivedHome) rememberPackFocus(null);
    return arrivedHome ? null : rememberedPackFocus();
  });
  const setFocused = useCallback((id: string | null) => {
    rememberPackFocus(id);
    // Mid-swipe: rendered as a transition, so it yields to the frames of the swipe.
    startTransition(() => setFocusedState(id));
  }, []);
  const [addingFunds, setAddingFunds] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const packs = usePacks();

  const all = useMemo(() => packs.data?.packs ?? [], [packs.data]);
  const qc = useQueryClient();
  const tabs = useMemo(() => shelvesFor(packs.data?.categories ?? [], all), [packs.data, all]);
  // The top switch is one tab per shelf (For Him, For Her); a shelf several categories share
  // gets a category row under it (Fragrances, Makeup, Bags). The unisex Vault shelf folds into the
  // Vault tab, which holds every pack (behind the `vault` flag); its open categories are on For Him
  // and For Her too.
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
  // The switch answers the tap at once (its capsule slides to the new tab) while the new shelf
  // renders behind it as a transition: a shelf of boxes is the heaviest render on this screen, and
  // it must never hold the capsule (or a second tap) back.
  const [aiming, setAiming] = useState<string | null>(null);
  const [vaultCategory, pickCategory] = useVaultCategory();
  if (aiming !== null && aiming === (inVault ? VAULT : tab?.key)) setAiming(null);
  const go = (key: string, update: () => void) => {
    setAiming(key);
    startTransition(update);
  };
  const pickGroup = (id: string) => {
    if (id === VAULT) {
      // The Vault tab opens on All, even when it's tapped again from a category.
      pickCategory('all');
      if (inVault && !aiming) return;
      changeLook('dark', () => go(VAULT, () => setPicked(VAULT)));
      return;
    }
    const g = groups.find((x) => x.id === id);
    if (!g || (g === group && !aiming)) return;
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(categoryKey(g.id));
    } catch {
      remembered = null;
    }
    pickShelf((g.tabs.find((t) => t.key === remembered) ?? g.tabs[0]!).key);
  };
  const shelf = useMemo(() => (tab ? packsOn(all, tab) : []), [all, tab]);
  const current = shelf.find((p) => p.id === focused) ?? shelf[0] ?? null;
  const index = current ? shelf.indexOf(current) : 0;
  // The pages of the pack in view and the next few, fetched once the shelf has settled: opening
  // one then draws at once instead of a black page with a spinner (12 Dec 2026 user test, speed-01).
  // The Vault's own list isn't known here: its first packs.
  const ahead = useMemo(() => packsToPrefetch(inVault ? all : shelf, inVault ? 0 : index), [inVault, all, shelf, index]);
  const aheadKey = ahead.map((p) => p.id).join();
  // Keyed by the ids: a new array of the same packs asks nothing again.
  useEffect(() => prefetchPackDetails(qc, ahead), [qc, aheadKey]);
  // For Her turns the tab to the vanity look; For Him stays the brand's dark.
  usePackLook(inVault ? undefined : shelf[0]?.palette);
  // A fading carousel must not clear the new shelf's handle when it finally unmounts.
  const carousel = useMemo(() => createRef<CarouselApi>(), [tab?.key]);

  const stageId = inVault ? VAULT : (group?.id ?? 'none');
  const groupIndex = inVault ? groups.length : groups.findIndex((g) => g.id === stageId);

  // Every shelf's first boxes with their bottles ready before they're asked for: a switch then
  // shows the box as it will be, not an empty window that fills a moment later.
  useEffect(() => {
    // On Data Saver or a slow connection those bytes would hold up the pack on screen.
    if (all.length === 0 || holdBackPrefetch()) return;
    let gone = false;
    const run = async () => {
      const seen = new Map<string, number>();
      const urls: string[][] = [[], []];
      for (const p of all) {
        const n = seen.get(shelfKey(p)) ?? 0;
        if (n >= 2) continue;
        seen.set(shelfKey(p), n + 1);
        p.topItems.slice(0, 2).forEach((item, i) => {
          const url = stillOf(item);
          if (url) urls[i]!.push(url);
        });
      }
      // Each box's first bottle, then its second; a few at a time, so that what the player asks for
      // meanwhile (a pack, a swipe) isn't in line behind fifty pictures.
      const next = [...new Set(urls.flat())];
      await Promise.all([0, 1, 2, 3].map(async () => {
        for (let url = next.shift(); url && !gone; url = next.shift()) await loadImage(url);
      }));
    };
    // After the page's own load: the shelf on screen, and the pack page's code, go first.
    let idle = 0;
    let timer = 0;
    const later = () => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(() => void run(), { timeout: 2000 });
      else timer = window.setTimeout(() => void run(), 400);
    };
    if (document.readyState === 'complete') later();
    else window.addEventListener('load', later, { once: true });
    return () => {
      gone = true;
      window.removeEventListener('load', later);
      if (idle) cancelIdleCallback(idle);
      clearTimeout(timer);
    };
  }, [all]);

  // The Vault's boxes drawn while the shelf is idle, so tapping Vault mounts them already drawn.
  const categories = packs.data?.categories;
  useEffect(() => {
    // Not on Data Saver or a slow connection: a photo per pack, for a tab nobody tapped yet.
    if (!vaultOn || inVault || !categories || all.length === 0 || holdBackPrefetch()) return;
    return prewarmVault(categories, all);
  }, [vaultOn, inVault, categories, all]);

  const pickShelf = (key: string) => {
    if (key === tab?.key) {
      // A second tap can reverse the choice before the first transition has committed.
      if (aiming) go(key, () => setPicked(key));
      return;
    }
    const to = tabs.find((t) => t.key === key);
    const next = to && packsOn(all, to)[0];
    // The old shelf cross-fades into the new one when the look changes with it.
    changeLook(isVanity(next?.palette) ? 'vanity' : 'dark', () =>
      go(key, () => {
        // A new shelf starts at its first pack.
        setFocused(null);
        setPicked(key);
      }),
    );
  };
  const open = (p: PackSummary) => navTransition('push', () => navigate(`/packs/${p.slug}`));
  // Tapped on the first screen, before this page was in (public/early.js): opened now.
  useEffect(() => {
    if (!current) return;
    const slug = document.documentElement.dataset.earlyTap;
    delete document.documentElement.dataset.earlyTap;
    if (slug === current.slug) open(current);
  }, [!current]);
  // A box, its name or View pack with ⌘/Ctrl or the middle button opens the pack in a new tab, as a
  // link would (desktop-08); they stay buttons, for the carousel's own keys and taps.
  const inNewTab = (e: ReactMouseEvent) => {
    if (!(e.metaKey || e.ctrlKey || e.button === 1)) return;
    const href = (e.target as Element).closest<HTMLElement>('[data-href]')?.dataset.href;
    if (!href) return;
    e.preventDefault();
    e.stopPropagation();
    window.open(href, '_blank', 'noopener');
  };

  // The logo, tapped while this screen is open: back to the top, the first shelf and its first
  // pack, with the same motion as picking them (a shelf switch, or the shelf gliding back).
  const goHome = useRef<() => void>(() => {});
  goHome.current = () => {
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const first = groups[0]?.tabs[0];
    if (!first) return;
    if (inVault || tab?.key !== first.key) pickShelf(first.key);
    else carousel.current?.go(0);
  };
  useEffect(() => onHome(() => goHome.current()), []);
  // On a short phone the title shares the account pill's row, and the shelf gets its height.
  const screenHeight = useSmallViewportHeight();
  const short = screenHeight <= SHORT_SCREEN;
  // A phone on its side: the wide layout, but the box beside its name, price and View pack, all on
  // the first screen (sizes-02, first-timer-12).
  const landscape = useWide() && screenHeight <= LANDSCAPE_HEIGHT;
  // The same on a phone too narrow for the wide layout, which keeps its tab bar and its carousel.
  const side = useSmallOnItsSide();
  // Someone who hasn't signed in can ask what this is: How It Works opens the tour (first-timer-01).
  const signedOut = useApp().phase === 'signedOut';

  return (
    <main className="page pk-shelf-page" data-short={short || undefined} data-tight={(short && tightScreen(screenHeight)) || undefined} data-landscape={landscape || undefined} data-side={side || undefined} data-visitor={signedOut || undefined} onClickCapture={inNewTab} onAuxClick={inNewTab}>
      <ShelfGlow shelf={all} current={current} />
      <h1 className="page-title">Packs</h1>
      <div className="page-toolbar pk-toolbar">
        <AccountPill onAddFunds={() => setAddingFunds(true)} />
      </div>
      {signedOut && (
        <div className="pk-intro">
          <p>One random item per pack.</p>
          <button type="button" className="pk-how" onPointerDown={preloadHowItWorks} onClick={() => setShowHowItWorks(true)}>
            How it works
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {groups.length + (vaultOn ? 1 : 0) > 1 && (group || inVault) ? (
        <Segmented
          tabs={[...groups.map((g) => ({ key: g.id, label: g.label })), ...(vaultOn ? [{ key: VAULT, label: 'Vault' }] : [])]}
          value={aiming === VAULT ? VAULT : aiming !== null ? (groups.find((g) => g.tabs.some((t) => t.key === aiming))?.id ?? group?.id ?? VAULT) : inVault ? VAULT : group!.id}
          onChange={pickGroup}
          label="Shelf"
        />
      ) : null}
      <Stage id={stageId} index={groupIndex} top={inVault}>
        {inVault ? (
          <VaultView category={vaultCategory} onCategoryChange={pickCategory} packs={all} categories={packs.data?.categories ?? []} />
        ) : packs.error && all.length === 0 ? (
          <ErrorState message={loadMessage(packs.error)} retry={() => void packs.refetch()} />
        ) : current && group && tab ? (
          <>
            {group.tabs.length > 1 ? (
              <Segmented className="pk-categories" tabs={group.tabs.map((t) => ({ key: t.key, label: t.category }))} value={aiming !== null && group.tabs.some((t) => t.key === aiming) ? aiming : tab.key} onChange={pickShelf} label="Category" />
            ) : null}
            <Stage id={tab.key} index={group.tabs.indexOf(tab)}>
              <div className="pk-shelf-row">
                <PackCarousel packs={shelf} focused={current.id} onFocus={setFocused} onOpen={open} apiRef={carousel} fitHeight={landscape} />
                <PackShelfInfo pack={current} index={index} count={shelf.length} onOpen={() => open(current)} />
              </div>
            </Stage>
          </>
        ) : packs.isPending ? (
          <EarlyPage kind="shelf" titled />
        ) : packs.isSuccess && all.length === 0 ? (
          <NoPacks retry={() => void packs.refetch()} />
        ) : null}
      </Stage>

      <Suspense fallback={null}>
        <DepositSheet open={addingFunds} onClose={() => setAddingFunds(false)} forPack={inVault ? undefined : (current ?? undefined)} />
      </Suspense>
      <HowItWorksSheet open={showHowItWorks} onClose={() => setShowHowItWorks(false)} />
    </main>
  );
}

type Layer = { id: string; index: number; top?: boolean; node: ReactNode };

/**
 * Leave the current shelf in place until its replacement commits. Keep each keyed layer in
 * DOM order while it fades so a quick reversal retargets the same transition, even on a third tap.
 */
function Stage({ id, index, top, children }: { id: string; index: number; top?: boolean; children: ReactNode }) {
  const latest = useRef<Layer>({ id, index, top, node: children });
  /** The shelf on screen, as committed: a fade-out that ends late never takes it away. */
  const shown = useRef(id);
  const [layers, setLayers] = useState<Layer[]>([latest.current]);
  const [active, setActive] = useState(id);
  if (id !== active) {
    // The initial loading indicator can disappear immediately when the catalog arrives.
    const next = latest.current.index < 0 ? [] : layers.map((l) => (l.id === active ? latest.current : l));
    if (!next.some((l) => l.id === id)) next.push({ id, index, top, node: children });
    setLayers(next);
    setActive(id);
  } else if (!layers.some((l) => l.id === id)) {
    // Never an empty stage: the shelf on screen always has its layer (Vault → For Him → Vault on a
    // slow phone: the Vault's fade-out ended as it came back and took it away, 16 Dec 2026 CI).
    setLayers([...layers, { id, index, top, node: children }]);
  }
  useLayoutEffect(() => {
    latest.current = { id, index, top, node: children };
    shown.current = id;
  });
  // A hidden tab or a switch before first paint may never fire transitionend.
  useEffect(() => {
    if (layers.length < 2) return;
    const timer = setTimeout(() => setLayers((all) => all.filter((l) => l.id === id)), 400);
    return () => clearTimeout(timer);
  }, [layers, id]);

  return (
    <div className="pk-stage">
      {layers.map((layer) => {
        const out = layer.id !== id;
        const delta = out ? layer.index - index : index - latest.current.index;
        const side = latest.current.index < 0 || !delta ? undefined : delta < 0 ? 'left' : 'right';
        return (
          <div
            key={layer.id}
            className="pk-layer"
            data-side={side}
            data-top={layer.top || undefined}
            inert={out || undefined}
            aria-hidden={out || undefined}
            onTransitionEnd={(e) => {
              if (out && e.target === e.currentTarget && e.propertyName === 'opacity') {
                setLayers((all) => all.filter((l) => l !== layer || l.id === shown.current));
              }
            }}
          >
            <div className="pk-layer-body">{out ? layer.node : children}</div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The page, lit in the colour of the pack in the middle. Cross-fades as the middle changes, and
 * between shelves too: every pack has its layer, lit or not.
 */
function ShelfGlow({ shelf, current }: { shelf: PackSummary[]; current: PackSummary | null }) {
  // Only the light that's on and the two it's fading from: one full-screen layer per pack on the
  // shelf was a stack of screen-sized layers for the compositor to hold through every swipe.
  const [recent, setRecent] = useState<string[]>(() => (current ? [current.id] : []));
  if (current && recent[0] !== current.id) setRecent([current.id, ...recent.filter((id) => id !== current.id)].slice(0, 3));
  const lit = recent.map((id) => shelf.find((p) => p.id === id)).filter((p): p is PackSummary => !!p);
  return (
    <div className="pk-glow" aria-hidden="true">
      {lit.map((p) => {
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

/** A phone box's width over its shelf's height: 0.54 W wide in a shelf W / 1.3 tall. */
const BOX_PER_SHELF = 0.54 * 1.3;
/** Clear space kept between View pack and the tab bar's fade; the smallest phones give it to the box. */
const shelfGap = (screen: number) => (screen < 600 ? 12 : 16);

/**
 * The height left for the phone shelf on the first screen: the screen with the browser's bars
 * showing, less everything above the shelf, the name/price/View pack block under it and the tab
 * bar. Measured from layout offsets (not rects), so a slide or a lean mid-animation doesn't count.
 * null until measured.
 */
function useShelfRoom(frame: RefObject<HTMLElement | null>, width: number, packs: PackSummary[]): number | null {
  const [room, setRoom] = useState<number | null>(null);
  // A "Restocking" chip sits over the name of a paused pack: room is kept for it on a shelf that
  // has one, so the shelf doesn't change height as the middle pack changes.
  const anyPaused = packs.some((p) => p.status === 'paused');
  const screen = useSmallViewportHeight();
  // The signed-out line above the shelf comes and goes with the session.
  const phase = useApp().phase;
  // On its side the name stands beside the shelf, not under it.
  const beside = useSmallOnItsSide();
  useLayoutEffect(() => {
    const measure = () => {
      const el = frame.current;
      if (!el) return;
      let top = 0;
      for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
      const head = el.parentElement?.querySelector<HTMLElement>('.pk-xfade-head .pk-xfade-in');
      const chip = head?.querySelector<HTMLElement>('.pk-restocking');
      const chipRoom = 28;
      const under = beside ? 0 : (head ? head.offsetHeight - (chip ? chipRoom : 0) : 136) + (anyPaused ? chipRoom : 0);
      const bar = document.querySelector<HTMLElement>('.tabbar');
      const barRoom = bar ? bar.offsetHeight + (parseFloat(getComputedStyle(bar).bottom) || 0) : 82;
      setRoom(Math.round(screen - barRoom - top - under - (beside ? 4 : shelfGap(screen))));
    };
    measure();
  }, [frame, width, anyPaused, screen, phase, beside]);
  return room;
}

/** Whether packs.css leans and shrinks the slots on the compositor (animation-timeline: view()). */
const SCROLL_DRIVEN = typeof CSS !== 'undefined' && CSS.supports('animation-timeline: view()');

/** What the shelf's picker drives: bring pack `i` to the middle. */
export interface CarouselApi {
  go: (i: number) => void;
}

interface CarouselProps {
  packs: PackSummary[];
  focused: string;
  onFocus: (id: string) => void;
  onOpen: (p: PackSummary) => void;
  apiRef: RefObject<CarouselApi | null>;
}

/** PackCarousel: native scroll-snap on phones, a transform-driven row on wide screens (DeskCarousel). */
function PackCarousel({ fitHeight, ...props }: CarouselProps & { fitHeight?: boolean }) {
  return useWide() ? <DeskCarousel {...props} Box={ShelfBox} fitHeight={fitHeight} /> : <PhoneCarousel {...props} />;
}

/**
 * The phone carousel: the packs side by side, snapping a pack at a time. Each pack gets half the
 * width, so its neighbours show at the edges; the ones either side sit smaller and dimmer, leaning away.
 */
function PhoneCarousel({ packs, focused, onFocus, onOpen, apiRef }: CarouselProps) {
  const wide = useWide();
  const [frame, width] = useWidth<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  const reduceMotion = useReducedMotion();

  // Geometry (PacksView.swift: slot = width * 0.5, box = min(width * 0.54, 250), height = width / 1.3).
  // On a phone the shelf also gives way to the screen's height: the name, price and View pack
  // under it stay above the tab bar, and the box shrinks with the shelf (same proportions).
  const room = useShelfRoom(frame, width, packs);
  const slot = wide ? width / (width >= 960 ? 5 : 3) : width * 0.5;
  const phoneHeight = shelfHeight(width / 1.3, room, tightScreen(smallViewportHeight()) ? 104 : undefined);
  const box = wide ? Math.min(slot * 1.08, 250) : Math.min(width * 0.54, 250, phoneHeight * BOX_PER_SHELF);
  const height = wide ? (box / 0.8) * 1.14 : phoneHeight;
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
    const nearest = Math.max(0, Math.min(packs.length - 1, Math.round(pos)));
    const resting = Math.abs(pos - nearest) < 0.01;
    // Where the compositor does this (scroll-driven), writing it again every scroll frame only
    // restyles every slot for nothing: it's written once at rest, for a frame with animations off.
    if (!SCROLL_DRIVEN || resting) {
      slots.current.forEach((s, i) => {
        if (!s) return;
        const phase = Math.max(-1, Math.min(1, (i - pos) / reach));
        const away = Math.abs(phase);
        s.style.transform = `scale(${1 - 0.38 * away}) rotate(${reduceMotion ? 0 : phase * 4}deg)`;
        s.style.opacity = String(1 - 0.58 * away);
      });
    }
    if (heading.current !== null) {
      if (nearest === heading.current && Math.abs(pos - nearest) < 0.01) heading.current = null;
    } else if (nearest !== focusedRef.current) {
      focusedRef.current = nearest;
      onFocus(packs[nearest]!.id);
    }
    clearTimeout(restTimer.current);
    if (resting) setRestingIndex(nearest);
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
  }, [slot, apiRef]);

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

  // Arrows step; Home and End go to the first and last pack (desktop-09).
  const onKey = (e: KeyboardEvent) => {
    const buttons = scroller.current?.querySelectorAll<HTMLButtonElement>('.pk-box-btn');
    if (!buttons) return;
    // The focused button advances synchronously, even when React is still painting the last pack.
    const at = Array.from(buttons).findIndex((button) => button === e.target);
    const from = at < 0 ? focusedIndex : at;
    const to = ({ ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: packs.length - 1 } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(packs.length - 1, to));
    heading.current = null;
    scroller.current?.scrollTo({ left: next * slot, behavior: 'instant' });
    paint();
    buttons[next]?.focus({ preventScroll: true });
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
                    data-href={`/packs/${p.slug}`}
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
  const heroes = useMemo(() => pack.topItems.filter((i) => modelOf(i)), [pack.topItems]);
  const front: ItemCard | null = heroes[0] ?? null;
  return (
    <span className="pk-box" data-paused={pack.status === 'paused' || undefined}>
      <PackBox pack={pack} front={front} heroes={heroes} rotatesHero={rotates} style={{ width: '100%' }} />
    </span>
  );
});

/** Under the shelf: the middle pack's name and price, where it sits on the shelf, and its best bottles. */
function PackShelfInfo({ pack, index, count, onOpen }: { pack: PackSummary; index: number; count: number; onOpen: () => void }) {
  const price = cents(pack.priceCents);
  // Someone new (a creator's link): opening a pack's page is the one thing to do here.
  const View = useApp().phase === 'signedOut' ? PrimaryButton : SecondaryButton;
  return (
    <div className="pk-info">
      <Crossfade id={pack.id} className="pk-xfade-head">
        <button
          type="button"
          className="pk-info-head pressable"
          data-href={`/packs/${pack.slug}`}
          onClick={onOpen}
          aria-label={`${pack.name}, ${formatMoney(price)}`}
          aria-description="Opens the pack"
        >
          {pack.status === 'paused' && <span className="pk-restocking">Restocking</span>}
          <FitText className={`pk-info-name ${tierClass(pack.tier)}`}>{pack.name}</FitText>
          <span className="pk-info-price">{formatMoney(price)}</span>
        </button>
        {/* The visible way in, besides tapping the box or its name. */}
        <View type="button" className="btn-compact pk-view-pack" data-href={`/packs/${pack.slug}`} onClick={onOpen} aria-label={`View pack, ${pack.name}`}>
          View pack
        </View>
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
    // One copy on its way out at most: a fast swipe drops the oldest instead of stacking them.
    setLeaving([shown]);
    setShown({ id, node: children });
  }
  const drop = (gone: string) => setLeaving((l) => l.filter((x) => x.id !== gone));
  // If a fade never runs (a hidden tab, an old browser), the outgoing copies still go.
  useEffect(() => {
    if (leaving.length === 0) return;
    const t = setTimeout(() => setLeaving([]), 600);
    return () => clearTimeout(t);
  }, [leaving]);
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
              onTransitionEnd={(e) => {
                if (e.target === e.currentTarget && e.propertyName === 'opacity') drop(l.id);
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
    <div className="pk-dots" aria-hidden="true" style={{ width: count * 6 + 12 + Math.max(0, count - 1) * 7 }}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} data-on={i === index || undefined} />
      ))}
    </div>
  );
}

/** The pack's three most valuable bottles, each with its chance, and how much of the player's favorites are in here. */
function TopPulls({ pack }: { pack: PackSummary }) {
  const wants = useWants();
  const wanted = wants.packs[pack.id] ?? 0;
  return (
    <section className="pk-top">
      <div className="pk-top-head">
        <h2 className="eyebrow">Top pulls</h2>
        {wanted > 0 && <span className="pk-top-wants"><BookmarkIcon size={12} />{wanted} in your favorites</span>}
      </div>
      <ul>
        {pack.topItems.slice(0, 3).map((item) => {
          const value = cents(item.fmvCents);
          // Missing from an API older than this page.
          const n = item.oneIn ?? null;
          const want = wants.has(productKey({ item }));
          return (
            <li key={item.id} aria-label={[fullItemLabel(item), formatMoney(value), n && `1 in ${n.toLocaleString('en-US')}`, want && 'in your favorites'].filter(Boolean).join(', ')}>
              <BottleThumb item={item} />
              <span className="pk-top-text" aria-hidden="true">
                <span className="pk-top-name">{want && <BookmarkIcon className="pk-want" size={12} />}{itemLabel(item)}</span>
                <span className="pk-top-value">{formatMoney(value)}{n !== null && <small>{oneInShort(n)}</small>}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

