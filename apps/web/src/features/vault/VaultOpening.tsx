/**
 * The vault opening, on the always-dark stage (port of VaultOpening.swift). Every pack opens
 * this way: three mines are thrown at the door and arm; they count down (holding at their
 * fastest until the purchase lands), go off in a chain and blow the door off its hinges; the
 * vault is left full of smoke with a shape in it; its light climbs the tiers one color at a
 * time to the pull's own; then the key light finds the bottle and it comes forward.
 *
 * One clock drives everything: the sequence is a timeline (script.ts) sampled each frame, so any
 * moment can be drawn exactly (dev `?freeze=<s>` holds one, like iOS's DEMO_FREEZE_AT). Layers,
 * bottom to top: the stage, the frame (canvas), the vault's light (WebGL, plus-lighter), the
 * bottle (ItemVisual), the smoke (WebGL), the door (canvas + CSS-blurred glows, CSS 3D for its
 * flight), the mines and the blast's smoke (canvas), everything bright (canvas, plus-lighter).
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react';
import type { ItemCard, Rarity } from '../../api/types';
import { ItemVisual, type GlintHandle } from '../../art/ItemVisual';
import { IS_WEBKIT } from '../../lib/webkit';
import type { GlassStyle } from '../../art/glass/useGlass';
import { stageTint } from '../../art/products/productSpec';
import { RarityChip } from '../../design/components';
import { rarityRank } from '../../lib/rarity';
import { fireBeat, setScoreActive } from './beats';
import { cuesFor } from './audio/cues';
import { VaultScore } from './audio/engine';
import { keyframes, Motion, quint, spring, SPRING_BOUNCY, type Curve } from './curves';
import { APPLE_REF_UNIX, FREEZE_AT, FROZEN_EPOCH_REF_SECONDS } from './demo';
import {
  BLUR_TO_CSS,
  drawChargeRing,
  drawDoorBase,
  DOOR_LAYERS,
  drawExplosionFire,
  drawExplosionSmoke,
  drawFlashRing,
  drawFrameBase,
  drawFrameBody,
  drawInnerDoor,
  drawInterior,
  drawLip,
  drawMine,
  drawMineGlow,
  drawParticles,
  drawWash,
  type DoorState,
} from './draw';
import { Brand, FINISHES, kitGlow, revealBox, rgba, vaultLight, VaultMetrics, VanityStage, type RGB, type StageLight, type VaultFinish } from './metrics';
import { VaultFlags } from './flags';
import { buildTimeline, CHAIN_STAGGER, lastHit, type TrackName, type VaultExit, type VaultTimeline } from './script';
import { AirLayer } from './shaders';
import { Sounds } from './sounds';
import { itemLabel, keepUnits } from '../../lib/itemLabel';
import './vault.css';

export type { VaultExit };

export interface VaultHandle {
  /** Straight to the open vault (only once the pull is in, and not after it's finished). */
  skip(): void;
}

export interface VaultOpeningProps {
  /** The pull. null while the purchase is in flight: the mines arm and hold their countdown. */
  item: ItemCard | null;
  /** The vault's metal: the pack's (see vaultFinishFor). Steel when absent. */
  finish?: VaultFinish;
  /**
   * The stage's light: the kit's mint and volt, or a For Her pack's rose and champagne on a berry
   * ground. The vault, the mines and the blast are the same either way.
   */
  light?: StageLight;
  rarity: Rarity | null;
  /** The purchase failed: the mines stand down and the door stays shut. */
  failed?: boolean;
  /** Keeps the bottle's name under the vault for good (otherwise the panel takes over from it). */
  standalone?: boolean;
  /** Space kept clear above and below the vault (the opening's top bar and its panel). */
  reserved?: { top: number; bottom: number; right?: number };
  /** Set once the pull is sold or kept: the bottle leaves for the balance or the collection. */
  exit?: VaultExit | null;
  /**
   * Where the balance is (viewport px): a sold bottle flies to it, wherever the layout put the
   * balance. Without it, up and to the right, as on iOS.
   */
  exitTo?: { x: number; y: number } | null;
  /** A sold bottle reached the balance (near the end of its flight): the balance catches it. */
  onArrive?: () => void;
  onOpened?: () => void;
  /** Off where the opening is only an illustration: no haptics, no sound. */
  haptics?: boolean;
  /** Scales every beat; below 1 plays faster. */
  pace?: number;
  /** Plays again after a beat, for as long as it's on screen. */
  loops?: boolean;
  /** Names the pull under the bottle once it's revealed. */
  caption?: boolean;
  /** The panel is on its way up and carries the name now: the caption steps aside. */
  panelUp?: boolean;
  /** A repeat opening: the build-up plays quicker. */
  quick?: boolean;
  /** Safe-area insets to keep the vault inside; defaults to the page's. */
  insets?: { top: number; bottom: number };
  /** Ignore the dev freeze (the How it works loop). */
  live?: boolean;
  handle?: Ref<VaultHandle>;
}

/** The ground's light from above: the kit's green, or the vanity's berry (top, middle, edge). */
const STAGE_GROUND: Record<StageLight, [string, string, string]> = {
  kit: ['#14402a', '#07140d', '#030705'],
  vanity: ['#3a1f2a', '#170c12', VanityStage.ground],
};

/** Between the vault's frame and the caption under it. */
const CAPTION_GAP = 22;
/** After the bottle leaves: its flight (Motion.momentum) and the light settling (0.7 s), with a margin. */
const EXIT_SETTLE = Math.max(0.7, Motion.momentum().duration) + 0.3;
/** SwiftUI shadow radius → CSS drop-shadow blur (twice the Gaussian's deviation). */
const SHADOW_TO_CSS = 2 * BLUR_TO_CSS;
/**
 * Samples per CSS pixel for the vault's light and smoke while it plays. Both are soft noise, so
 * they look the same drawn this coarsely and scaled up, and they're the frame's GPU cost: drawn
 * at the screen's own resolution they dropped frames through the blast. A frozen (parity) frame
 * still draws them at full resolution.
 */
const AIR_SCALE = 0.5;

/**
 * The style and attribute writes of the frame loop, made only when the value changed: most hold
 * still most frames, and an unchanged filter or SVG attribute written again can still make the
 * browser redo the work behind it.
 */
const written = new WeakMap<Element, Map<string, string>>();
function put(el: HTMLElement | SVGElement | null | undefined, prop: string, value: string) {
  if (!el) return;
  let last = written.get(el);
  if (!last) written.set(el, (last = new Map()));
  if (last.get(prop) === value) return;
  last.set(prop, value);
  el.style.setProperty(prop, value);
}
function putAttr(el: Element | null | undefined, name: string, value: string) {
  if (!el) return;
  let last = written.get(el);
  if (!last) written.set(el, (last = new Map()));
  const key = `@${name}`;
  if (last.get(key) === value) return;
  last.set(key, value);
  el.setAttribute(name, value);
}

function useReducedMotion(): boolean {
  const [reduced, set] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => set(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** Reads the page's safe-area insets (env() via the --safe-* tokens). */
function readInsets(probe: HTMLElement | null): { top: number; bottom: number } {
  if (!probe) return { top: 0, bottom: 0 };
  const cs = getComputedStyle(probe);
  return { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
}

interface Layout {
  d: number;
  /** Door center, relative to the stage. */
  cx: number;
  cy: number;
  /** Top of the caption, relative to the stage. */
  captionTop: number;
  width: number;
}

function layoutFor(W0: number, H: number, insets: { top: number; bottom: number }, top: number, bottom: number, below: number, right = 0): Layout {
  const W = Math.max(0, W0 - right);
  const boxTop = insets.top + 8 + top;
  const boxH = Math.max(0, H - insets.top - insets.bottom - (8 + top) - (16 + bottom));
  const d = Math.max(0, Math.min(W * 0.72, (boxH - below) / (VaultMetrics.frame + 0.12)));
  const frame = d * VaultMetrics.frame;
  const y = Math.min(boxH / 2, boxH - below - frame / 2);
  return { d, cx: W / 2, cy: boxTop + y, captionTop: boxTop + y + frame / 2 + CAPTION_GAP, width: W };
}

const mixLayout = (a: Layout, b: Layout, k: number): Layout => ({
  d: a.d + (b.d - a.d) * k,
  cx: a.cx + (b.cx - a.cx) * k,
  cy: a.cy + (b.cy - a.cy) * k,
  captionTop: a.captionTop + (b.captionTop - a.captionTop) * k,
  width: b.width,
});

/** The layout moving from one place to another (the panel coming up), on a spring. */
interface LayoutAnim {
  from: Layout;
  to: Layout;
  /** When it started (seconds, the frame clock); null until the first frame that draws it. */
  at: number | null;
  /** Not moving: drawn at `to`. */
  still: boolean;
  curve: Curve;
  tightFrom: number;
  tightTo: number;
  bobFrom: number | null;
  /**
   * The size everything that has pixels of its own (the cached steel, the door's canvases, the
   * bottle's box) is drawn at while the layout moves: the larger end, so a spring of the vault's
   * size is a scale on the compositor, not a redraw every frame.
   */
  ref: number;
}

const now = () => performance.now() / 1000;

export function VaultOpening(props: VaultOpeningProps) {
  const {
    item,
    rarity,
    failed = false,
    standalone = false,
    reserved = { top: 0, bottom: 0 },
    exit = null,
    exitTo = null,
    onArrive,
    onOpened,
    haptics = true,
    pace = 1,
    loops = false,
    caption = true,
    panelUp = false,
    light: stageLight = 'kit',
    quick = false,
    live = false,
    handle,
    finish = FINISHES.steel,
  } = props;
  const reduced = useReducedMotion();
  const freeze = live ? null : FREEZE_AT;
  const frozen = freeze !== null;

  const stageRef = useRef<HTMLDivElement>(null);
  const exitToRef = useRef(exitTo);
  exitToRef.current = exitTo;
  const exitAim = useRef<{ x: number; y: number } | null>(null);
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;
  const arrived = useRef(false);
  const probeRef = useRef<HTMLDivElement>(null);
  const bgGlowRef = useRef<HTMLDivElement>(null);
  const bgDimRef = useRef<HTMLDivElement>(null);
  const underRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLCanvasElement>(null);
  const bottleRef = useRef<HTMLDivElement>(null);
  const smokeRef = useRef<HTMLCanvasElement>(null);
  const doorRef = useRef<HTMLDivElement>(null);
  const doorLayers = useRef<(HTMLCanvasElement | null)[]>([]);
  const overRef = useRef<HTMLCanvasElement>(null);
  /** The legendary second vault: over the bottle and the smoke, under the outer door. */
  const innerRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const sparksRef = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const captionBrandRef = useRef<HTMLDivElement>(null);
  const captionNameRef = useRef<HTMLDivElement>(null);
  const captionChipRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const brightRef = useRef<SVGFEFuncRElement>(null);
  const brightGRef = useRef<SVGFEFuncGElement>(null);
  const brightBRef = useRef<SVGFEFuncBElement>(null);
  const filterId = useMemo(() => `vault-bright-${Math.random().toString(36).slice(2, 8)}`, []);

  const [size, setSize] = useState({ w: 0, h: 0 });
  const [captionHeight, setCaptionHeight] = useState(0);
  /** The glint across the bottle's glass, moved without a render. */
  const glintRef = useRef<GlintHandle>(null);
  /** The reveal and the exit each kick the liquid once. */
  const kicked = useRef<{ reveal: number | null; exit: boolean }>({ reveal: null, exit: false });
  const glint = useRef<number | null>(null);
  /** The frame clock (seconds, rAF's timestamp): one moment for everything drawn in a frame. */
  const clock = useRef(now());

  // The sequence's inputs: they rebuild the timeline when they change.
  const [run, setRun] = useState(0);
  // The pull is named to screen readers only once the reveal has played.
  const [announced, setAnnounced] = useState(false);
  const announcedRef = useRef(false);
  // Keyed on the item's id, not the object: a refetch hands over an equal item after the reveal,
  // and un-announcing it then (with the loop already still) left the label at "Opening the vault".
  const itemId = item?.id ?? null;
  useEffect(() => {
    announcedRef.current = false;
    setAnnounced(false);
  }, [run, itemId]);
  /**
   * The timeline's zero: the first frame drawn (or the first ask, if the score asks first), not
   * the render. Mounting (two WebGL contexts, the steel cache) would otherwise eat the opening's
   * first beats, and its fade-in would start part-way through.
   */
  const startRef = useRef<number | null>(null);
  const startAt = (at: number) => (startRef.current ??= at);
  const [pullAt, setPullAt] = useState<number | null>(null);
  const [skipAt, setSkipAt] = useState<number | null>(null);
  const [failAt, setFailAt] = useState<number | null>(null);
  const [exitAt, setExitAt] = useState<{ kind: VaultExit; at: number } | null>(null);
  const [horizon, setHorizon] = useState(30);

  const vt = useCallback(() => (freeze !== null ? freeze : now() - startAt(now())), [freeze]);
  const rank = rarity ? rarityRank(rarity) : null;
  /** The bottle as glass. Its light follows the tier (set per frame); epic and legendary split it into colour. */
  const glassStyle = useMemo<GlassStyle>(
    () => ({ env: [1, 1, 1], envStrength: 0.4, dispersion: rank === 4 ? 1 : rank === 3 ? 0.6 : 0 }),
    [rank],
  );
  const pulled = item !== null && rarity !== null;
  /** The juice's colour, for the light it throws on the floor. */
  const juice = useMemo<[number, number, number]>(() => {
    // The light through a bottle's juice, or off a product's colour; anything else throws plain light.
    if (!item || item.display.art.kind === 'object') return [1, 1, 1];
    const j = stageTint(item);
    return [j.r, j.g, j.b];
  }, [item]);

  /** The item's box: a bottle's, or its own shape (a lipstick, a tote). */
  const box = useMemo(() => revealBox(item?.display.aspect), [item]);

  // The pull lands: the countdown can let go.
  useLayoutEffect(() => {
    if (pulled && pullAt === null) setPullAt(frozen ? -1 : vt());
  }, [pulled, pullAt, frozen, vt]);

  useEffect(() => {
    if (failed && failAt === null) setFailAt(frozen ? 0 : vt());
  }, [failed, failAt, frozen, vt]);

  useEffect(() => {
    if (exit && exitAt === null) setExitAt({ kind: exit, at: frozen ? (freeze ?? 0) - 10 : vt() });
    if (!exit && exitAt !== null) setExitAt(null);
  }, [exit, exitAt, frozen, freeze, vt]);

  const timeline: VaultTimeline = useMemo(
    () =>
      buildTimeline({
        rank: pulled ? rank : null,
        pullAt: frozen ? null : pullAt,
        reduced,
        quick,
        pace,
        skipAt,
        failAt,
        exit: exitAt,
        horizon,
        secondVault: VaultFlags.secondVault,
        tell: VaultFlags.tell,
        light: stageLight,
      }),
    // `run` restarts the sequence (loops).
    [pulled, rank, pullAt, frozen, reduced, quick, pace, skipAt, failAt, exitAt, horizon, run, stageLight],
  );
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  const skip = useCallback(() => {
    const tl = timelineRef.current;
    if (frozen || !pulled || failed || skipAt !== null) return;
    const t = vt();
    if (tl.finishedAt !== null && t >= tl.finishedAt) return;
    setSkipAt(t);
  }, [frozen, pulled, failed, skipAt, vt]);

  useImperativeHandle(handle, () => ({ skip }), [skip]);

  // Size and safe area.
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCaptionHeight(el.getBoundingClientRect().height));
    ro.observe(el);
    setCaptionHeight(el.getBoundingClientRect().height);
    return () => ro.disconnect();
  }, []);

  // Layout target, and the spring that carries the vault there when the panel comes up.
  const insets = useMemo(() => props.insets ?? readInsets(probeRef.current), [props.insets, size]);
  const captioned = standalone || (caption && reserved.bottom === 0 && !reserved.right);
  // When the panel comes up the caption steps aside: it fades out (Motion.fade) where it is, and
  // only then leaves the page, instead of vanishing in the frame the panel starts to rise.
  const captionOut = !standalone && (panelUp || !captioned);
  const captionOutAt = useRef<number | null>(null);
  const [captionFading, setCaptionFading] = useState(false);
  useLayoutEffect(() => {
    if (!captionOut) {
      captionOutAt.current = null;
      setCaptionFading(false);
      return;
    }
    if (captionOutAt.current !== null) return;
    captionOutAt.current = now();
    setCaptionFading(true);
    const t = setTimeout(() => setCaptionFading(false), Motion.fade().duration * 1000 + 50);
    return () => clearTimeout(t);
  }, [captionOut]);
  const target = useMemo(
    () => layoutFor(size.w, size.h, insets, reserved.top, reserved.bottom, captioned ? captionHeight + CAPTION_GAP : 0, reserved.right ?? 0),
    [size, insets, reserved.top, reserved.bottom, reserved.right, captioned, captionHeight],
  );
  const layoutAnim = useRef<LayoutAnim | null>(null);
  /** The bottle's drift as last drawn: the panel's spring takes it over (as SwiftUI's merging spring does). */
  const lastBob = useRef(0);
  const tight = reserved.bottom > 0 ? 1 : 0;
  const currentLayout = useRef<{ layout: Layout; tight: number } | null>(null);
  useLayoutEffect(() => {
    const cur = currentLayout.current;
    if (!cur || cur.layout.d === 0 || size.w === 0) {
      layoutAnim.current = { from: target, to: target, at: null, still: true, curve: Motion.sheet(), tightFrom: tight, tightTo: tight, bobFrom: null, ref: target.d };
      return;
    }
    // The layout's spring also catches the bottle's drift and settles it at the top. It starts
    // on the next frame drawn, the frame a CSS animation started now (the panel) starts on.
    const bobFrom = timelineRef.current.finishedAt !== null ? lastBob.current : null;
    layoutAnim.current = {
      from: cur.layout,
      to: target,
      at: null,
      still: false,
      curve: reduced ? Motion.fade() : Motion.sheet(),
      tightFrom: cur.tight,
      tightTo: tight,
      bobFrom,
      ref: Math.max(cur.layout.d, target.d),
    };
  }, [target, tight, size.w, reduced]);

  /** Device pixels per CSS pixel for the canvases (at most 2 while playing). */
  const dprRef = useRef(frozen ? window.devicePixelRatio || 1 : Math.min(window.devicePixelRatio || 1, 2));
  /** Whether each full-stage canvas has something on it (an empty one is cleared once and hidden). */
  const inked = useRef(new Map<HTMLCanvasElement, boolean>());

  // GL layers.
  const air = useRef<{ glow: AirLayer; smoke: AirLayer } | null>(null);
  useEffect(() => {
    if (!glowRef.current || !smokeRef.current) return;
    const layers = { glow: new AirLayer(glowRef.current, 'glow'), smoke: new AirLayer(smokeRef.current, 'smoke') };
    air.current = layers;
    // Compile both shaders in a quiet moment, not on their first frame (the blast).
    const warm = () => {
      layers.glow.warm();
      layers.smoke.warm();
    };
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(warm, { timeout: 1500 }) : null;
    const timer = idle === null ? setTimeout(warm, 300) : null;
    return () => {
      if (idle !== null) cancelIdleCallback(idle);
      if (timer !== null) clearTimeout(timer);
      air.current = null;
      // The contexts stay (a canvas hands back the same one; see GlassLayer.dispose), but their
      // screen-sized buffers go now rather than whenever the canvases are collected: Rip another
      // mounts a fresh stage on the tap's frame.
      for (const layer of [layers.glow, layers.smoke]) layer.resize(1, 1, 1);
    };
  }, []);

  // Cached steel: the frame's and the door's engraving, redrawn only when the size changes.
  const cache = useRef<{ key: string; frame: HTMLCanvasElement | null; door: HTMLCanvasElement | null }>({ key: '', frame: null, door: null });
  const doorKey = useRef('');
  /** What the under canvas was last drawn from (see draw). */
  const underDrawn = useRef('');
  /** Nothing left to animate: the frame loop stops after this frame. */
  const still = useRef(false);

  const fired = useRef({ beat: -Infinity, opened: false, run: -1 });
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;

  // The score: every sound of the opening scheduled ahead on the audio clock, and rescheduled
  // (diffed) whenever the timeline is rebuilt. Same gate as the beats: not for the silent
  // illustration, not for frozen frames. Until it's ready (audio still locked, stems loading)
  // the beats play the old one-shots instead.
  useEffect(() => {
    if (!haptics || frozen) return;
    const cues = cuesFor(timeline, finish, rank ?? 0);
    let live = true;
    void VaultScore.prepare(cues).then(() => {
      if (!live || !VaultScore.ready) return;
      setScoreActive(true);
      VaultScore.schedule(cues, vt());
    });
    return () => {
      live = false;
    };
  }, [timeline, finish, rank, haptics, frozen, vt]);

  // Haptics and sound stop when the opening goes away.
  useEffect(() => {
    if (!haptics) return;
    void Sounds.prepare();
    return () => {
      VaultScore.stopAll();
      setScoreActive(false);
      fireBeat({ kind: 'hush' });
    };
  }, [haptics]);

  // The frame loop. Every frame is drawn at its own timestamp (not whenever the code gets to
  // it), so the steps between frames are even.
  // Once the bottle has left and the vault's light has settled, nothing on the stage moves that
  // anyone is watching (iOS stops its idle loops there too): the loop stops instead of redrawing
  // the same frame. Any render (a resize, a new run) starts it again for as long as it's needed.
  useEffect(() => {
    let raf = 0;
    const frame = (ts: number) => {
      clock.current = ts / 1000;
      draw();
      raf = still.current ? 0 : requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });

  function draw() {
    still.current = false;
    const stage = stageRef.current;
    if (!stage || size.w === 0) return;
    const tl = timelineRef.current;
    const at = clock.current;
    let t = freeze !== null ? freeze : at - startAt(at);

    // Loops: hold on the open vault, then play it all again.
    if (loops && !frozen && tl.finishedAt !== null && t > tl.finishedAt + 2.2 * pace) {
      startRef.current = at;
      fired.current = { beat: -Infinity, opened: false, run: run + 1 };
      setRun((r) => r + 1);
      t = 0;
    }
    // While the pull is out, keep the held countdown written ahead.
    if (!pulled && !frozen && t > horizon - 5) setHorizon(t + 30);

    // Beats.
    if (haptics && !frozen) {
      for (const b of tl.beats) {
        if (b.at > fired.current.beat && b.at <= t) fireBeat(b.beat);
      }
    }
    fired.current.beat = Math.max(fired.current.beat, t);
    if (tl.finishedAt !== null && t >= tl.finishedAt && !fired.current.opened) {
      fired.current.opened = true;
      queueMicrotask(() => onOpenedRef.current?.());
    }

    const v = (name: TrackName) => tl.tracks[name].value(t);

    // Layout (real time: the panel coming up).
    const la = layoutAnim.current;
    let L = target;
    let tightK = tight;
    let layoutAge = 0;
    if (la) {
      if (la.at === null) la.at = at;
      layoutAge = at - la.at;
      const k = la.still ? 1 : la.curve.at(layoutAge);
      L = mixLayout(la.from, la.to, k);
      tightK = la.tightFrom + (la.tightTo - la.tightFrom) * k;
    }
    currentLayout.current = { layout: L, tight: tightK };
    const d = L.d;
    if (d <= 0) return;
    /** The size the pixel-backed parts are drawn at (see LayoutAnim.ref); a frozen frame draws them at `d`. */
    const drawD = frozen || !la || la.ref <= 0 ? d : la.ref;
    const dpr = dprRef.current;
    const W = size.w;
    const H = size.h;

    // Wall time (Apple reference seconds): the noise, the tremor, the dust.
    const wall = frozen ? FROZEN_EPOCH_REF_SECONDS + t : (performance.timeOrigin / 1000 + at) - APPLE_REF_UNIX;

    // Stage.
    const ambient = v('ambient');
    const dim = v('dim');
    put(bgGlowRef.current, 'opacity', String(ambient));
    put(bgDimRef.current, 'opacity', String(dim));

    // Camera.
    const shown = v('shown');
    const push = v('push');
    const hit = lastHit(tl.hits.value(t), t);
    const kick = hit === null ? 1 : keyframes(1, [
      { kind: 'cubic', to: 0.98, duration: 0.05 },
      { kind: 'spring', to: 1, duration: 0.45, response: 0.24, damping: 0.45 },
    ], t - hit);
    const rattle = v('rattle');
    let rx = 0;
    let ry = 0;
    if (rattle > 0) {
      const tt = wall % 60;
      const a = 0.09 * rattle * (d / 15);
      rx = a * (0.6 * Math.sin(tt * 170) + 0.4 * Math.sin(tt * 258 + 1));
      ry = a * (0.6 * Math.cos(tt * 196 + 0.4) + 0.4 * Math.sin(tt * 233));
    }
    let sx = 0;
    let sy = 0;
    if (tl.shakeAt !== null && t >= tl.shakeAt && t - tl.shakeAt < 0.6) {
      const a = d / 18;
      const e = t - tl.shakeAt;
      sx = keyframes(0, [0.04, 0.07, 0.07, 0.08, 0.09, 0.1, 0.12].map((dur, i) => ({ kind: 'linear' as const, to: [a, -0.8 * a, 0.62 * a, -0.44 * a, 0.25 * a, -0.12 * a, 0][i]!, duration: dur })), e);
      sy = keyframes(0, [0.05, 0.07, 0.08, 0.09, 0.1, 0.12].map((dur, i) => ({ kind: 'linear' as const, to: [-0.7 * a, 0.56 * a, -0.38 * a, 0.25 * a, -0.12 * a, 0][i]!, duration: dur })), e);
    }
    const shownScale = 0.94 + 0.06 * shown;
    const S = shownScale * kick * push;
    const ox = L.cx + shownScale * kick * (rx + sx);
    const oy = L.cy + shownScale * kick * (ry + sy);
    const opacity = Math.max(0, Math.min(1, shown));

    const tint: RGB = [v('tintR'), v('tintG'), v('tintB')];
    const light = v('light');
    const atmosphere = tl.atmosphere.value(t);

    // Canvases share one setup: stage-sized, device pixels, camera transform. Each is set up
    // (cleared) only once something is drawn on it this frame; the ones nothing touched are
    // cleared once at the end and hidden, so an empty full-screen layer isn't composited.
    const drawn = new Set<HTMLCanvasElement>();
    const prep = (c: HTMLCanvasElement | null) => {
      if (!c) return null;
      const pw = Math.round(W * dpr);
      const ph = Math.round(H * dpr);
      if (c.width !== pw || c.height !== ph) {
        c.width = pw;
        c.height = ph;
      }
      put(c, 'width', `${W}px`);
      put(c, 'height', `${H}px`);
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * ox, dpr * oy);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      put(c, 'opacity', String(opacity));
      put(c, 'visibility', 'visible');
      inked.current.set(c, true);
      drawn.add(c);
      return ctx;
    };
    /** A canvas's context, set up the first time it's asked for this frame. */
    const lazy = (ref: { current: HTMLCanvasElement | null }, setup?: (ctx: CanvasRenderingContext2D) => void) => {
      let ctx: CanvasRenderingContext2D | null | undefined;
      return () => {
        if (ctx === undefined) {
          ctx = prep(ref.current);
          if (ctx) setup?.(ctx);
        }
        return ctx;
      };
    };

    // Cached steel (live only; a frozen frame is drawn as vectors).
    const cacheKey = `${drawD.toFixed(1)}|${dpr}|${finish.id}`;
    if (!frozen && cache.current.key !== cacheKey) {
      const k = dpr * 1.15;
      const make = (span: number, paint: (c: CanvasRenderingContext2D) => void) => {
        const c = document.createElement('canvas');
        c.width = Math.ceil(span * k);
        c.height = Math.ceil(span * k);
        const x = c.getContext('2d');
        if (!x) return null;
        x.setTransform((c.width / span), 0, 0, c.height / span, c.width / 2, c.height / 2);
        paint(x);
        return c;
      };
      cache.current = {
        key: cacheKey,
        frame: make(drawD * VaultMetrics.frame, (c) => drawFrameBase(c, drawD, finish)),
        door: make(drawD * 1.2, (c) => drawDoorBase(c, drawD, finish)),
      };
    }

    // Under: the wash, the frame, the interior, the lip. None of it moves on its own, so it's
    // redrawn only when something it's drawn from changes (not every frame of the idle bob).
    const wash = v('wash');
    const hinges = v('hinges');
    const scorch = v('scorch');
    const underKey = [W, H, dpr, d.toFixed(2), S.toFixed(4), ox.toFixed(2), oy.toFixed(2), opacity.toFixed(3), wash.toFixed(3), hinges.toFixed(3), scorch.toFixed(3), light.toFixed(3), tint.map((c) => c.toFixed(3)).join(','), finish.id, cache.current.key, frozen ? t : ''].join('|');
    const under = underKey === underDrawn.current ? null : prep(underRef.current);
    if (under) underDrawn.current = underKey;
    if (under) {
      drawWash(under, d, wash, tint);
      drawFrameBody(under, d, hinges, scorch, reduced, frozen ? undefined : (cache.current.frame ?? undefined), finish);
      drawInterior(under, d, light, tint);
      drawLip(under, d);
    }

    // The vault's light and smoke.
    const a = air.current;
    const airScale = frozen ? dpr : AIR_SCALE;
    const lit = v('air');
    const airTime = reduced ? 12 : wall % 3600;
    if (a && glowRef.current && smokeRef.current) {
      for (const [layer, el] of [[a.glow, glowRef.current], [a.smoke, smokeRef.current]] as const) {
        layer.resize(W, H, airScale);
        put(el, 'width', `${W}px`);
        put(el, 'height', `${H}px`);
        put(el, 'opacity', String(opacity));
      }
      const glowOn = atmosphere && lit > 0;
      if (atmosphere) {
        const det = tl.detonatedAt.value(t);
        const frame = { cx: ox, cy: oy, radius: (d / 2) * S, time: airTime, light: lit, tint };
        // The caustic pool sits where the bottle's foot is (same sums as the bottle below, in
        // mouth radii), comes up with the reveal, and leaves with the bottle.
        const fwd = v('forward');
        const footScale = 0.82 + (VaultMetrics.hero - 0.82) * fwd;
        const floor = 2 * (0.05 - 0.062 * fwd) + box.height * footScale;
        const caustic = reduced ? 0 : Math.max(0, Math.min(1, v('revealed'))) * (0.3 + 0.12 * (rank ?? 0)) * (1 - v('exit'));
        if (glowOn) a.glow.draw({ ...frame, caustic, juice, floor }, W);
        else a.glow.clear();
        a.smoke.draw({ ...frame, blast: det === null ? 30 : Math.min(t - det, 30), smoke: v('smoke') }, W);
      } else {
        a.glow.clear();
        a.smoke.clear();
      }
      put(glowRef.current, 'visibility', glowOn ? 'visible' : 'hidden');
      put(smokeRef.current, 'visibility', atmosphere ? 'visible' : 'hidden');
    }

    // The bottle.
    const bottle = bottleRef.current;
    if (bottle) {
      // The box is drawD-sized (it changes only when the layout does, so the photo isn't redrawn
      // each frame of a layout spring); d / drawD folds into the transform.
      const bw = drawD * box.width;
      const bh = drawD * box.height;
      const f = v('forward');
      const hero = VaultMetrics.hero + (VaultMetrics.heroTight - VaultMetrics.hero) * tightK;
      const fScale = 0.82 + (hero - 0.82) * f;
      let bob = v('bob');
      if (la && la.bobFrom !== null && !reduced) bob = la.bobFrom + (1 - la.bobFrom) * la.curve.at(layoutAge);
      lastBob.current = bob;
      const offY = d * (0.05 + (-0.012 - 0.05) * f) + d * (0.012 - 0.024 * bob);
      const e = v('exit');
      const exitKind = tl.exitKind;
      const eScale = reduced ? 1 : 1 + (0.3 - 1) * e;
      // To the balance: aimed at where it is, measured once as the flight starts.
      if (exitKind !== 'toBalance' || !exitToRef.current) exitAim.current = null;
      else if (!exitAim.current && bottle.offsetParent) {
        const r = bottle.offsetParent.getBoundingClientRect();
        exitAim.current = { x: (exitToRef.current.x - r.left - ox) / S, y: (exitToRef.current.y - r.top - oy) / S - 0.3 * offY };
      }
      const aim = exitAim.current ?? { x: d * 0.5, y: -d * 1.6 };
      const ex = reduced || !exitKind ? 0 : (exitKind === 'toBalance' ? aim.x : 0) * e;
      const ey = reduced || !exitKind ? 0 : (exitKind === 'toBalance' ? aim.y : d * 1.7) * e;
      if (exitKind !== 'toBalance') arrived.current = false;
      else if (e >= 0.85 && !arrived.current) {
        arrived.current = true;
        onArriveRef.current?.();
      }
      const A = S * eScale * fScale * (d / drawD);
      const tx = ox + S * (ex + eScale * 0) - A * (bw / 2);
      const ty = oy + S * (ey + eScale * offY) - A * (bh / 2);
      put(bottle, 'width', `${bw}px`);
      put(bottle, 'height', `${bh}px`);
      put(bottle, 'transform', `matrix(${A},0,0,${A},${tx},${ty})`);
      const op = v('silhouette') * (1 - e) * opacity;
      put(bottle, 'opacity', String(Math.max(0, Math.min(1, op))));
      const rev = Math.max(0, Math.min(1, v('revealed')));
      const intercept = String(-1 + rev);
      putAttr(brightRef.current, 'intercept', intercept);
      putAttr(brightGRef.current, 'intercept', intercept);
      putAttr(brightBRef.current, 'intercept', intercept);
      const shadowA = 0.9 + (0.42 - 0.9) * rev;
      // In the box's own units (the shadow scales with the transform).
      const shadowR = drawD * (0.03 + 0.04 * rev);
      const shadow = `drop-shadow(0 0 ${shadowR * SHADOW_TO_CSS}px ${rgba(tint, shadowA)})`;
      // SwiftUI's brightness(-1 + revealed), an SVG filter the browser runs in software: only
      // while it's between its ends. At -1 it's brightness(0) (every color clamps to black, alpha
      // kept), at 0 nothing at all.
      // Safari gets CSS brightness for the ramp (its SVG filter output goes stale between frames).
      const ramp = IS_WEBKIT && !frozen ? `brightness(${rev}) ` : `url(#${filterId}) `;
      const lift = frozen || (rev > 0 && rev < 1) ? ramp : rev <= 0 ? 'brightness(0) ' : '';
      put(bottle, 'filter', lift + shadow);
      put(bottle, 'visibility', op > 0.001 ? 'visible' : 'hidden');
      const g = reduced ? null : Math.round(v('glint') * 100) / 100;
      if (g !== glint.current && (g === null || g > 0 || glint.current !== null)) glint.current = g;
      glintRef.current?.set(glint.current);
      // The glass: lit by the vault's light (the tier climb animates it), and the liquid kicked
      // once when the bottle comes forward and once when it leaves.
      const handle = glintRef.current;
      if (handle) {
        handle.env([tint[0], tint[1], tint[2]], (0.35 + 0.65 * rev) * (0.8 + 0.12 * (rank ?? 0)));
        const revealAt = tl.revealAt.value(t);
        if (revealAt !== null && kicked.current.reveal !== revealAt) {
          kicked.current.reveal = revealAt;
          if (!frozen) handle.kick(2.2 + 0.5 * (rank ?? 0));
        }
        if (!exitKind) kicked.current.exit = false;
        if (exitKind && e > 0 && !kicked.current.exit) {
          kicked.current.exit = true;
          if (!frozen) handle.kick(exitKind === 'toBalance' ? -3.2 : 2.6);
        }
      }
    }

    // The door.
    const door = doorRef.current;
    if (door) {
      // drawingGroup flattens the door into its own d × d layer: whatever reaches past it is cut
      // off. It's drawn E × E (E = drawD, see LayoutAnim.ref) and scaled to d.
      const E = drawD;
      const p = v('doorFlight');
      const fade = 1 - Math.min(Math.max((p - 0.5) / 0.5, 0), 1);
      const doorOpacity = v('doorOpacity') * fade * opacity;
      put(door, 'opacity', String(Math.max(0, doorOpacity)));
      put(door, 'visibility', doorOpacity > 0.001 ? 'visible' : 'hidden');
      put(door, 'width', `${E}px`);
      put(door, 'height', `${E}px`);
      // SwiftUI's rotation3DEffect(-38°, axis (1, 0.3, 0), perspective 0.5) is CSS rotate3d with the
      // same angle and perspective(2d): 0.5 over the d-wide door. Checked against SwiftUI's own render
      // and Mobile Safari. (Playwright's WebKit draws CSS perspective wrongly: see parity/states-rip.ts.)
      const flight = p > 0 && !reduced
        ? ` translate(${-d * 0.25 * p}px,${-d * 0.55 * p}px) scale(${1 + 2.6 * p}) rotate(${220 * p}deg) perspective(${d * 2}px) rotate3d(1,0.3,0,${-38 * p}deg)`
        : '';
      const fit = E === d ? '' : ` scale(${d / E})`;
      put(door, 'transform', `translate(${ox}px,${oy}px) scale(${S})${flight}${fit} translate(${-E / 2}px,${-E / 2}px)`);
      put(door, 'filter', p > 0 && !reduced ? `blur(${E * 0.017 * p * BLUR_TO_CSS}px)` : '');
      if (doorOpacity > 0.001) {
        const litAt = tl.litAt.value(t);
        const s: DoorState = {
          arcs: [v('arc0'), v('arc1'), v('arc2')],
          heat: Math.max(0, v('heat')),
          lit: v('lit'),
          popAge: litAt === null || t - litAt > 0.5 ? null : t - litAt,
          finish,
          tell: Math.max(0, v('tell')),
          tellColor: vaultLight(rank ?? 0),
        };
        const res = frozen ? dpr * S : dpr * 1.15;
        // Heat, light and the tell only brighten what's there: a step of 1/150 can't be seen, and
        // repainting the blurred glows for less (every frame of the 2.5 s build-up) is what costs.
        const q = (x: number) => (Math.round(x * 150) / 150).toFixed(4);
        const key = `${finish.id}|${q(s.tell!)}|${E.toFixed(1)}|${res.toFixed(3)}|${s.arcs.map((x) => x.toFixed(3)).join(',')}|${q(s.heat)}|${q(s.lit)}|${s.popAge?.toFixed(3)}`;
        if (key !== doorKey.current) {
          doorKey.current = key;
          const paint = (c: HTMLCanvasElement | null, fn: (ctx: CanvasRenderingContext2D) => void, blur: number) => {
            if (!c) return;
            const pw = Math.round(E * res);
            if (c.width !== pw || c.height !== pw) {
              c.width = pw;
              c.height = pw;
            }
            put(c, 'width', `${E}px`);
            put(c, 'height', `${E}px`);
            put(c, 'filter', blur > 0 ? `blur(${blur * BLUR_TO_CSS}px)` : '');
            const ctx = c.getContext('2d');
            if (!ctx) return;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, pw, pw);
            ctx.setTransform(res, 0, 0, res, pw / 2, pw / 2);
            fn(ctx);
          };
          const base = frozen ? undefined : (cache.current.door ?? undefined);
          DOOR_LAYERS.forEach((layer, i) => {
            const c = doorLayers.current[i] ?? null;
            if (layer.kind === 'plain') paint(c, (x) => layer.paint(x, E, s, base), 0);
            else paint(c, (x) => layer.paint(x, E, s), E * layer.blur);
          });
        }
      }
    }

    // Over: the mines, and the blast's smoke.
    const overCtx = lazy(overRef);
    // Everything bright adds: to what's under it and to each other.
    const fxCtx = lazy(fxRef, (c) => (c.globalCompositeOperation = 'lighter'));
    const minesOn = v('mines');
    const hot = v('hot') > 0.5;
    const charge = v('charge');
    const mineSize = d * VaultMetrics.mine;
    for (let i = 0; i < 3; i++) {
      const progress = reduced ? 1 : Math.min(Math.max(v(`throw${i}` as TrackName), 0), 1);
      const away = 1 - progress;
      const mineOpacity = Math.min(1, progress * 6) * minesOn * (reduced ? Math.max(0, v(`throw${i}` as TrackName)) : 1);
      if (mineOpacity <= 0.001) continue;
      const biteAt = tl.bites[i] ?? null;
      const bite = biteAt === null || t < biteAt ? 1 : keyframes(1, [
        { kind: 'cubic', to: 0.86, duration: 0.04 },
        { kind: 'spring', to: 1, duration: 0.4, ...SPRING_BOUNCY },
      ], t - biteAt);
      const angle = (VaultMetrics.knobAngles[i]! * Math.PI) / 180;
      const [kx, ky] = VaultMetrics.knob(i, d);
      const place = (ctx: CanvasRenderingContext2D) => {
        ctx.save();
        ctx.translate(kx + Math.cos(angle) * d * 0.8 * away, ky + Math.sin(angle) * d * 0.8 * away);
        ctx.scale(1 + 2.3 * away, 1 + 2.3 * away);
        ctx.rotate((-80 * away * Math.PI) / 180);
        ctx.scale(bite, bite);
        ctx.globalAlpha = mineOpacity;
      };
      const led = v(`led${i}` as TrackName);
      const mines = overCtx();
      if (mines) {
        place(mines);
        drawMine(mines, mineSize, led, hot);
        mines.restore();
      }
      const glow = fxCtx();
      if (glow) {
        place(glow);
        drawMineGlow(glow, mineSize, led, hot);
        drawChargeRing(glow, mineSize, charge);
        glow.restore();
      }
    }

    // The blast: a canvas of its own in SwiftUI, so its fire adds to its smoke, not to the scene.
    const det = tl.detonatedAt.value(t);
    const blasting = det !== null && tl.exploding.value(t) && !reduced;
    // The legendary second vault.
    if (v('inner') > 0.001 && v('innerSwing') < 0.999) {
      const inner = prep(innerRef.current);
      if (inner) {
        drawInnerDoor(inner, d, {
          appear: v('inner'),
          dial: v('innerDial'),
          bolts: v('innerBolts'),
          seam: v('innerSeam'),
          swing: v('innerSwing'),
          light: vaultLight(4),
        });
      }
    }
    const over = blasting ? overCtx() : null;
    if (det !== null && over) {
      const e = t - det;
      drawExplosionSmoke(over, d, e, CHAIN_STAGGER);
      over.globalCompositeOperation = 'lighter';
      drawExplosionFire(over, d, e, CHAIN_STAGGER);
      over.globalCompositeOperation = 'source-over';
    }
    const fx = tl.ringOn.value(t) ? fxCtx() : null;
    if (fx) drawFlashRing(fx, d * 1.4, Brand.lime, v('ring'));
    // Sparks, rings, glints and dust: the same, light that adds up within its own canvas.
    const revealAt = tl.revealAt.value(t);
    // Screen readers hear the pull once it's revealed, not the moment it arrives.
    if (revealAt !== null && t >= revealAt && !announcedRef.current) {
      announcedRef.current = true;
      setAnnounced(true);
    }
    const sparks = tl.particles.value(t) ? prep(sparksRef.current) : null;
    if (sparks) {
      sparks.globalCompositeOperation = 'lighter';
      const hits = tl.hits.value(t);
      drawParticles(sparks, d, {
        hitAges: hits.map((h) => (h === null ? null : t - h)),
        pings: tl.pings.value(t).map((p) => ({ age: t - p.at, color: p.color })),
        revealAge: revealAt === null ? null : t - revealAt,
        // The reveal's flare in the kit's glow; the tier rings (pings) keep each rarity's colour.
        revealColor: rarity ? kitGlow(rarityRank(rarity), stageLight) : [1, 1, 1],
        rank: rank ?? 0,
        wall,
      });
    }

    // The canvases nothing was drawn on this frame: cleared once, then out of the composite.
    for (const c of [innerRef.current, overRef.current, fxRef.current, sparksRef.current]) {
      if (!c || drawn.has(c) || !inked.current.get(c)) continue;
      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      inked.current.set(c, false);
      put(c, 'visibility', 'hidden');
    }

    put(flashRef.current, 'opacity', String(Math.max(0, v('screenFlash'))));

    // Caption.
    const cap = captionRef.current;
    if (cap) {
      put(cap, 'top', `${L.captionTop}px`);
      put(cap, 'width', `${L.width - 48}px`);
      put(cap, 'left', `${L.cx - L.width / 2 + 24}px`);
      const labelAt = tl.labelAt;
      const fade = Motion.fade();
      const outAt = captionOutAt.current;
      // 1 while it's up; down to 0 over a fade once the panel has come up.
      const stay = outAt === null ? 1 : 1 - fade.at(now() - outAt);
      const up = labelAt !== null && t >= labelAt && stay > 0;
      const age = up && labelAt !== null ? t - labelAt : -1;
      const rise = quint(0.55);
      const chipSpring = spring(0.4, 0.6);
      const k1 = age < 0 ? 0 : reduced ? fade.at(age) : rise.at(age);
      const k2 = age < 0 ? 0 : reduced ? fade.at(age) : rise.at(age - 0.07);
      const k3 = age < 0 ? 0 : reduced ? fade.at(age) : chipSpring.at(age - 0.2);
      const style = (el: HTMLElement | null, o: number, transform: string, filter = '') => {
        put(el, 'opacity', String(Math.max(0, Math.min(1, o))));
        put(el, 'transform', transform);
        put(el, 'filter', filter);
      };
      style(captionBrandRef.current, k1 * stay, reduced ? '' : `translateY(${8 * (1 - k1)}px)`);
      style(captionNameRef.current, k2 * stay, reduced ? '' : `translateY(${12 * (1 - k2)}px)`, reduced || k2 >= 1 ? '' : `blur(${6 * (1 - k2) * BLUR_TO_CSS}px)`);
      style(captionChipRef.current, Math.min(1, k3) * stay, reduced ? '' : `scale(${0.8 + 0.2 * k3})`);
    }

    // Still: the bottle has gone, the light has settled and the vault isn't changing size.
    const ex = exitAt;
    const layoutDone = !la || la.still || layoutAge >= la.curve.duration;
    still.current = !frozen && !loops && ex !== null && t >= ex.at + EXIT_SETTLE && layoutDone;
  }

  const label = useMemo(() => {
    if (!item || !rarity || !announced) return 'Opening the vault';
    return `Vault open. ${itemLabel(item)}, ${rarity[0]!.toUpperCase()}${rarity.slice(1)}`;
  }, [item, rarity, announced]);

  const R = Math.max(size.w, size.h) * 0.85;
  const brand = item ? brandOf(item) : null;
  // The name's brand line in the kit's glow, not the rarity hue (that stays on the chip).
  const highlight = rarity ? kitGlow(rarityRank(rarity), stageLight) : ([1, 1, 1] as RGB);

  return (
    <div
      ref={stageRef}
      className="vault-stage"
      style={stageLight === 'vanity' ? { background: VanityStage.ground } : undefined}
      onClick={skip}
      role="img"
      aria-label={label}
    >
      <div ref={probeRef} className="vault-probe" aria-hidden="true" />
      {/* Said once the reveal has played (a label change alone isn't announced). */}
      <p className="visually-hidden" aria-live="polite">
        {announced && item && rarity ? label : ''}
      </p>
      <div className="vault-bg" aria-hidden="true">
        <div
          ref={bgGlowRef}
          className="vault-bg-glow"
          style={{
            background: `radial-gradient(circle ${R}px at 50% 30%, ${STAGE_GROUND[stageLight][0]} 0px, ${STAGE_GROUND[stageLight][1]} ${R / 2}px, ${STAGE_GROUND[stageLight][2]} ${R}px)`,
          }}
        />
        <div ref={bgDimRef} className="vault-bg-dim" />
      </div>
      <canvas ref={underRef} className="vault-layer" aria-hidden="true" />
      <canvas ref={glowRef} className="vault-layer vault-add" aria-hidden="true" />
      <div ref={bottleRef} className="vault-bottle" aria-hidden="true">
        {item && <ItemVisual item={item} glintRef={glintRef} glass={glassStyle} style={{ width: '100%', height: '100%' }} />}
      </div>
      <canvas ref={smokeRef} className="vault-layer" aria-hidden="true" />
      <canvas ref={innerRef} className="vault-layer" aria-hidden="true" />
      <div ref={doorRef} className="vault-door" aria-hidden="true">
        {DOOR_LAYERS.map((layer, i) => (
          <canvas
            key={i}
            ref={(el) => {
              doorLayers.current[i] = el;
            }}
            className={layer.kind === 'glow' ? 'vault-add' : undefined}
          />
        ))}
      </div>
      <canvas ref={overRef} className="vault-layer" aria-hidden="true" />
      <canvas ref={fxRef} className="vault-layer vault-add" aria-hidden="true" />
      <canvas ref={sparksRef} className="vault-layer" aria-hidden="true" />
      <svg width="0" height="0" className="vault-svg" aria-hidden="true">
        <filter id={filterId} colorInterpolationFilters="sRGB" x="-50%" y="-50%" width="200%" height="200%">
          <feComponentTransfer>
            <feFuncR ref={brightRef} type="linear" slope="1" intercept="-1" />
            <feFuncG ref={brightGRef} type="linear" slope="1" intercept="-1" />
            <feFuncB ref={brightBRef} type="linear" slope="1" intercept="-1" />
          </feComponentTransfer>
        </filter>
      </svg>
      {/* A two-line name's worth of space, measured once, so nothing moves when the name arrives. */}
      <div ref={measureRef} className="vault-caption vault-caption-measure" aria-hidden="true">
        <div className="vault-caption-brand">W</div>
        <div className="vault-caption-name">
          W
          <br />W
        </div>
        <RarityChip rarity="common" onStage />
      </div>
      {(captioned || captionFading) && item && rarity && (
        <div ref={captionRef} className="vault-caption" style={{ '--hl': rgba(highlight, 0.85) } as CSSProperties} aria-hidden="true">
          {brand && (
            <div ref={captionBrandRef} className="vault-caption-brand">
              {brand.toUpperCase()}
            </div>
          )}
          <FitName ref={captionNameRef} text={nameOf(item)} />
          <div ref={captionChipRef} className="vault-caption-chip">
            <RarityChip rarity={rarity} onStage stamp />
          </div>
        </div>
      )}
      <div ref={flashRef} className="vault-flash" aria-hidden="true" />
    </div>
  );
}

/** The name in bold system type, two lines at most, shrinking to 70% before it gives up (minimumScaleFactor). */
function FitName({ text, ref }: { text: string; ref: Ref<HTMLDivElement> }) {
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    let s = 1;
    el.style.fontSize = '';
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 41;
    while (s > 0.7 && el.scrollHeight > lh * 2 + 1) {
      s -= 0.02;
      el.style.fontSize = `calc(var(--text-large-title) * ${s})`;
    }
    setScale(s);
  }, [text]);
  return (
    <div ref={ref} className="vault-caption-name-wrap">
      <div ref={inner} className="vault-caption-name" style={scale < 1 ? { fontSize: `calc(var(--text-large-title) * ${scale})` } : undefined}>
        {text}
      </div>
    </div>
  );
}

export const brandOf = (item: ItemCard) => item.display.brand;
export const nameOf = (item: ItemCard) => item.display.name;
/** The detail line plus the first badge (for fragrance: "Eau de Parfum · 100 ml · Tester"; a sealed bottle has no badge). */
export const metaOf = (item: ItemCard) => keepUnits([item.display.detail, item.badges[0]].filter(Boolean).join(' · '));
