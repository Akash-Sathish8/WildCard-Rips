/**
 * The vault opening, on the always-dark stage (port of VaultOpening.swift). Every pack opens
 * this way: three mines are thrown at the door and arm; they count down (holding at their
 * fastest until the purchase lands), go off in a chain and blow the door off its hinges; the
 * vault is left full of smoke with a shape in it; its light climbs the tiers one color at a
 * time to the pull's own; then the key light finds the bottle and it comes forward.
 *
 * One clock drives everything: the sequence is a timeline (script.ts) sampled each frame, so any
 * moment can be drawn exactly (dev `?freeze=<s>` holds one, like iOS's DEMO_FREEZE_AT). Layers,
 * bottom to top: the stage, the wash, the frame, the vault's light (WebGL), the bottle's halo and
 * the bottle (ItemVisual), the smoke (WebGL), the second vault, the door (cool and warm faces, CSS
 * 3D for its flight), the charges and the blast (one stage canvas), the sparks and dust.
 *
 * Smooth on phones (12/13): the vault-sized canvases are painted only when what they show changes
 * and are moved by the camera as compositor transforms; nothing animates a CSS filter except the
 * bottle's brightness during its 0.5 s reveal; glows are pre-rendered sprites; no blend modes.
 *
 * First Light (`hands`): the player opens it themselves. The stage is dark, and the one light in
 * it follows their finger. They hold the door, let go, and it blows; then they find the pull in
 * the dark. script.ts writes what happens when; torch.ts is the light; what it shows is the veil
 * (the dark, one soft sprite moved on the compositor), the sheen on the steel, the lit smoke with
 * the pull's shadows in it (shaders.ts HAND) and the pull's own surface (relight.ts). Nobody
 * touching it, it plays by itself.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type Ref } from 'react';
import type { ItemCard, Rarity } from '../../api/types';
import { ItemVisual, type GlintHandle, type LiveRoom } from '../../art/ItemVisual';
import { stillOf } from '../../art/items3d';
import { stageTint } from '../../art/products/productSpec';
import { RarityChip } from '../../design/components';
import { rarityRank } from '../../lib/rarity';
import { fireBeat, setScoreActive } from './beats';
import { cuesFor } from './audio/cues';
import { VaultScore } from './audio/engine';
import { keyframes, Motion, quint, spring, SPRING_BOUNCY, type Curve } from './curves';
import { APPLE_REF_UNIX, FREEZE_AT, FROZEN_EPOCH_REF_SECONDS } from './demo';
import {
  BOLT_SPAN,
  cutToLight,
  drawBolts,
  drawChargeRing,
  drawDoor,
  drawDoorBase,
  drawDoorGlints,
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
  drawSheen,
  drawVeil,
  drawWash,
  softSprite,
  VEIL_SPAN,
  warmSprites,
  type DoorState,
} from './draw';
import { boltLight, Brand, FINISHES, handGlow, kitGlow, rarityGlow, revealBox, rgba, vaultLight, VaultMetrics, VanityStage, type RGB, type StageLight, type VaultFinish } from './metrics';
import { VaultFlags } from './flags';
import { Haptics } from './haptics';
import { Relight, subjectFor } from './relight';
import { FOUND_AT, LIFT, LOOK_IDLE, LOOK_LIMIT, searchPath, Torch, type Rect } from './torch';
import { buildTimeline, CHAIN_STAGGER, lastHit, type TrackName, type VaultExit, type VaultTimeline } from './script';
import { AirLayer } from './shaders';
import { Sounds } from './sounds';
import { fullItemLabel, keepUnits } from '../../lib/itemLabel';
import './vault.css';

export type { VaultExit };

/** Round the pull, for the live item: a cap comes off, a wallet opens, a LEGO box is swiped away. */
const LIVE_ROOM: LiveRoom = { x: 0.7, top: 0.35, bottom: 0.3 };

export interface VaultHandle {
  /** Straight to the open vault (only once the pull is in, and not after it's finished). */
  skip(): void;
  /** The space bar, down and up: a finger on the door. Where nothing is held (Reduce Motion), up skips. */
  press(): void;
  release(): void;
}

export interface VaultOpeningProps {
  /** The pull. null while the purchase is in flight: the mines arm and hold their countdown. */
  item: ItemCard | null;
  /** Retail value formatted for the screen-reader announcement after the reveal. */
  retailValue?: string;
  /** Sell-back offer formatted for the screen-reader announcement after the reveal. */
  sellOffer?: string | null;
  /** True once the visible value count-up has finished (defaults true when standalone). */
  valueReady?: boolean;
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
  /** Kept, or being shipped: the pull stays, set down on a shelf of light, or with a box drawn round it. */
  settled?: 'kept' | 'boxed' | null;
  /** The pull is in the light: nothing left to skip. */
  onRevealed?: () => void;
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
  /** First Light: the player opens it by touch (see the top of this file). Off: it plays by itself. */
  hands?: boolean;
  /** Ignore the dev freeze (the How it works loop). */
  live?: boolean;
  handle?: Ref<VaultHandle>;
}

/**
 * The ground's light from above (top, middle, edge): the site's own spotlight (--bg-spotlight),
 * neutral grey into black; a For Her pack's is the same with a faint warm cast.
 */
const STAGE_GROUND: Record<StageLight, [string, string, string]> = {
  kit: ['#1c1c1e', '#0a0a0b', '#000000'],
  vanity: ['#221b1f', '#0d0a0c', VanityStage.ground],
};

/** Between the vault's frame and the caption under it. */
const CAPTION_GAP = 22;
/** After the bottle leaves: its flight (Motion.momentum) and the light settling (0.7 s), with a margin. */
const EXIT_SETTLE = Math.max(0.7, Motion.momentum().duration) + 0.3;
/**
 * Samples per CSS pixel for the vault's light and smoke while it plays. Both are soft noise, so
 * they look the same drawn this coarsely and scaled up, and they're the frame's GPU cost: drawn
 * at the screen's own resolution they dropped frames through the blast. A frozen (parity) frame
 * still draws them at full resolution.
 */
const AIR_SCALE = 0.5;
/** On 3× screens (every recent iPhone) the air is drawn a little coarser still: it's soft either way. */
const AIR_SCALE_DENSE = 0.4;
/** How far each vault-sized canvas reaches, in door diameters (the hinges fly out of the frame's). */
const UNDER_SPAN = 2.0;
const DOOR_SPAN = 1.24;
const INNER_SPAN = 1.0;
const SPARK_SPAN = 2.5;
/** The wash's sprite (see drawWash): a soft gradient, scaled up on the compositor. */
const WASH_PX = 64;
const WASH_SPAN = 4.3;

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

/** Nobody has touched the door for this long: it opens by itself (sooner on a repeat). */
const PRESS_IDLE = 4;
const PRESS_IDLE_QUICK = 2.2;
/** Held this long past ready, it goes: the full sell-back price is on a clock. */
const HOLD_LIMIT = 7;
/**
 * The most one frame can add to a wait for the player. A phone that froze (or a tab that was away)
 * showed them nothing: that time isn't theirs, so the door doesn't go by itself the moment it's back.
 */
const LONGEST_LOOK = 0.25;
/**
 * What the opening does for them is stamped just after the frame that does it. That frame has already
 * played every beat up to its own time, so a beat landing exactly on it would never be felt or heard.
 * And only once (`was ??`): the next frame can come before the render that carries the first.
 */
const AFTER = 0.001;
/** A touch this short that hasn't moved is a tap: "get on with it". */
const TAP = 0.22;
const TAP_SLOP = 10;
/** The veil's sprite, and the light's radius in the dark, in door diameters: on the door, and on the pull. */
const VEIL_PX = 512;
const POOL_DOOR = 0.4;
const POOL_LOOK = 0.24;
/** How closely the light follows a finger (its spring's response, s): some weight, no lag you could see. */
const THEIRS = 0.05;
/** Frames this long on average (s), and the haze is drawn coarser: a slow phone gives up softness, not smoothness. */
const SLOW_FRAME = 1 / 42;
/** And its canvases then have this many pixels per point, not 2: about half as many to paint. */
const SLOW_DPR = 1.25;
/** This phone has shown it can't keep up. The next opening starts light instead of finding out again. */
let slowPhone = false;
const EMBER_PX = 44;
/** The pull's size while it is looked for (of its box): nearer than the shape the smoke usually shows. */
const LOOK_SCALE = 1.4;

/** What the player can do next, said in a word under the vault. */
const FROZEN_HANDS = { pressAt: 0.6, releaseAt: 2.6, foundAt: 5.6 };
type Cue = 'hold' | 'letGo' | 'look' | null;
const CUES: Record<Exclude<Cue, null>, string> = { hold: 'Hold', letGo: 'Let go', look: 'Move the light' };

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
    settled = null,
    onRevealed,
    onOpened,
    haptics = true,
    pace = 1,
    loops = false,
    caption = true,
    panelUp = false,
    light: stageLight = 'kit',
    quick = false,
    live = false,
    hands: byHand = false,
    handle,
    finish = FINISHES.steel,
  } = props;
  const reduced = useReducedMotion();
  const freeze = live ? null : FREEZE_AT;
  const frozen = freeze !== null;
  /** Reduce Motion keeps its own short opening: nothing to hold, nothing to search for. */
  const hands = byHand && !reduced;

  const stageRef = useRef<HTMLDivElement>(null);
  const exitToRef = useRef(exitTo);
  exitToRef.current = exitTo;
  const exitAim = useRef<{ x: number; y: number } | null>(null);
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;
  const arrived = useRef(false);
  /** The bottle on the stage is the live one. Sold before it was, it stays the still. */
  const liveUp = useRef(false);
  const onLive = useCallback((on: boolean) => {
    liveUp.current = on;
  }, []);
  const probeRef = useRef<HTMLDivElement>(null);
  const bgGlowRef = useRef<HTMLDivElement>(null);
  const bgDimRef = useRef<HTMLDivElement>(null);
  const washRef = useRef<HTMLCanvasElement>(null);
  const underRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLCanvasElement>(null);
  /** The light behind the bottle (was a drop-shadow filter on it, recomputed every frame). */
  const haloRef = useRef<HTMLDivElement>(null);
  const bottleRef = useRef<HTMLDivElement>(null);
  const smokeRef = useRef<HTMLCanvasElement>(null);
  const doorRef = useRef<HTMLDivElement>(null);
  /** The door painted cool and painted warm: the countdown fades from one to the other. */
  const doorCoolRef = useRef<HTMLCanvasElement>(null);
  const doorHotRef = useRef<HTMLCanvasElement>(null);
  /** The legendary second vault: over the bottle and the smoke, under the outer door. */
  const innerRef = useRef<HTMLCanvasElement>(null);
  /** Everything that moves fast (the charges, the blast, sparks, rings, dust): one canvas. */
  const fxRef = useRef<HTMLCanvasElement>(null);
  /** The bites' sparks, the tier hairlines, the reveal's bloom and the dust: vault-sized. */
  const sparksRef = useRef<HTMLCanvasElement>(null);
  /** First Light: the vault's bolts and the shafts of light they throw. */
  const boltsRef = useRef<HTMLCanvasElement>(null);
  const boltsDrawn = useRef('');
  const flashRef = useRef<HTMLDivElement>(null);
  const settledRef = useRef<HTMLDivElement>(null);
  /** When the pull was set down (the frame clock). */
  const settledAt = useRef<number | null>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const captionBrandRef = useRef<HTMLDivElement>(null);
  const captionNameRef = useRef<HTMLDivElement>(null);
  const captionChipRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  const [size, setSize] = useState({ w: 0, h: 0 });
  const [captionHeight, setCaptionHeight] = useState(0);
  /** The glint across the bottle's glass, moved without a render. */
  const glintRef = useRef<GlintHandle>(null);
  /** The reveal and the exit each kick the liquid once. */
  const glint = useRef<number | null>(null);
  /** The frame clock (seconds, rAF's timestamp): one moment for everything drawn in a frame. */
  const clock = useRef(now());
  const slow = useRef({ mean: 1 / 60, on: slowPhone });

  // The sequence's inputs: they rebuild the timeline when they change.
  const [run, setRun] = useState(0);
  // The pull is named to screen readers only once the reveal has played.
  const [announced, setAnnounced] = useState(false);
  /** The opening is over: from here the pull is the live 3D item, in its still's place. */
  const [atRest, setAtRest] = useState(false);
  /** Its box is swiped away: from here the light falls round the set. */
  const [unboxed, setUnboxed] = useState(false);
  const onUnboxed = () => {
    setUnboxed(true);
    // Its parts fall in from above: they come out from under the bar at the top, never across its words.
    const el = bottleRef.current?.querySelector<HTMLElement>('.live-item');
    const from = stageRef.current?.getBoundingClientRect().top;
    if (!el || from === undefined) return;
    const r = el.getBoundingClientRect();
    const under = (from + insets.top + reserved.top - r.top) / r.height;
    if (under > 0) el.style.maskImage = `linear-gradient(transparent ${(under * 100).toFixed(2)}%, #000 ${(under * 100 + 5).toFixed(2)}%)`;
  };
  const announcedRef = useRef(false);
  // Keyed on the item's id, not the object: a refetch hands over an equal item after the reveal,
  // and un-announcing it then (with the loop already still) left the label at "Opening the vault".
  const itemId = item?.id ?? null;
  useEffect(() => {
    announcedRef.current = false;
    setAnnounced(false);
    setAtRest(false);
    setUnboxed(false);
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
  const [pressAt, setPressAt] = useState<number | null>(null);
  const [releaseAt, setReleaseAt] = useState<number | null>(null);
  const [foundAt, setFoundAt] = useState<number | null>(null);
  const [cue, setCue] = useState<Cue>(null);
  const veilRef = useRef<HTMLCanvasElement>(null);
  /** The dark with no light in it at all (a legendary's blackout). */
  const shutRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLCanvasElement>(null);
  const relightRef = useRef<HTMLCanvasElement>(null);
  const emberRef = useRef<HTMLCanvasElement>(null);
  const torch = useRef<Torch>(null as unknown as Torch);
  torch.current ??= new Torch();
  /** The finger: where (px on the stage), whether it's down, and how the light was last asked for. */
  const finger = useRef({ x: 0, y: 0, down: false, touch: false, on: false, downAt: 0, fromX: 0, fromY: 0, movedAt: -Infinity, own: false });
  const relight = useRef<Relight | null>(null);
  /** The frame before this one (for the light's spring), when the light last lost the hand, and what was drawn of it. */
  const handFrame = useRef({ at: 0, aloneAt: null as number | null, quarter: 0, shown: 0, glints: '', cue: null as Cue, humming: false });
  /** What the opening is waiting for the player to do, and how long they have had it on screen. */
  const wait = useRef({ on: null as 'press' | 'letGo' | 'look' | null, seen: 0, at: 0 });
  /** The door's glints and the sheen, drawn once per size. */
  const metal = useRef<{ key: string; glints: HTMLCanvasElement; sheen: HTMLCanvasElement } | null>(null);

  const vt = useCallback(() => (freeze !== null ? freeze : now() - startAt(now())), [freeze]);
  const rank = rarity ? rarityRank(rarity) : null;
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
        // Frozen (a held frame): as someone would play it who holds a moment and then looks around.
        hands: byHand ? (frozen ? FROZEN_HANDS : { pressAt, releaseAt, foundAt }) : undefined,
      }),
    // `run` restarts the sequence (loops).
    [pulled, rank, pullAt, frozen, reduced, quick, pace, skipAt, failAt, exitAt, horizon, run, stageLight, byHand, pressAt, releaseAt, foundAt],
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

  // First Light: what a hand (or the space bar) does. A press is a press until it's let go; a tap
  // is always "go on": it starts the opening, then ends the search, then skips to the pull.
  const press = useCallback(() => {
    if (!hands || frozen || failed) return;
    if (pressAt === null) setPressAt(vt());
  }, [hands, frozen, failed, pressAt, vt]);
  const release = useCallback(
    (tap: boolean) => {
      if (!hands || frozen || failed || pressAt === null) return;
      if (releaseAt === null) return setReleaseAt(vt());
      if (!tap) return;
      const tl = timelineRef.current;
      const t = vt();
      if (tl.lookAt !== null && t >= tl.lookAt && foundAt === null) setFoundAt(t);
      // On a first pack an impatient second tap must not throw the whole thing away: until the dark
      // comes, only the Skip button skips.
      else if (quick || foundAt !== null) skip();
    },
    [hands, frozen, failed, quick, pressAt, releaseAt, foundAt, vt, skip],
  );
  const keyDownAt = useRef(0);
  useImperativeHandle(
    handle,
    () => ({
      skip,
      press: () => {
        keyDownAt.current = now();
        press();
      },
      release: () => (hands ? release(now() - keyDownAt.current < TAP * 1.5) : skip()),
    }),
    [hands, skip, press, release],
  );

  const at = (e: PointerEvent) => {
    const box = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    // The live item is held by its own hand (art/three/stage.ts).
    if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('.live-item')) return;
    // The finger may leave the stage (the panel, the edge of the glass): it still holds the door.
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    const p = at(e);
    finger.current = { ...finger.current, ...p, down: true, on: true, touch: e.pointerType !== 'mouse', downAt: now(), fromX: p.x, fromY: p.y, movedAt: now(), own: true };
    press();
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    Object.assign(finger.current, at(e), { on: true, movedAt: now(), own: true });
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || !finger.current.down) return;
    const f = finger.current;
    f.down = false;
    if (f.touch) f.on = false;
    release(e.type === 'pointerup' && now() - f.downAt < TAP && Math.hypot(f.x - f.fromX, f.y - f.fromY) < TAP_SLOP);
  };
  const onLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.isPrimary && !finger.current.down) finger.current.on = false;
  };

  // The pull's surface, made ready to be lit while the door is still shut.
  useEffect(() => {
    if (!hands || !relightRef.current) return;
    const r = new Relight(relightRef.current);
    relight.current = r;
    return () => {
      relight.current = null;
      r.dispose();
    };
  }, [hands]);
  const measured = size.w > 0;
  useEffect(() => {
    if (!hands || !item || !measured) return;
    let live = true;
    torch.current.reset();
    // After the frame that lays the bottle out: a drawn stand-in is read off the page.
    const id = setTimeout(() => {
      const el = bottleRef.current;
      if (!el) return;
      void subjectFor(el, stillOf(item, unboxed ? undefined : 'boxed')).then((s) => {
        if (!live || !s) return;
        relight.current?.load(s);
        air.current?.glow.setShape(s.image);
        const { regions, width, height } = s.maps;
        // Weighed over the whole box: the cutout's own place in it, nothing around it.
        torch.current.weigh((u, v) => {
          const x = (u - s.box.x) / s.box.w;
          const y = (v - s.box.y) / s.box.h;
          if (x < 0 || y < 0 || x >= 1 || y >= 1) return 0;
          return regions[(Math.floor(y * height) * width + Math.floor(x * width)) * 4 + 3]! / 255;
        });
      });
    }, 120);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [hands, itemId, measured, unboxed]);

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
  const dprRef = useRef(frozen ? window.devicePixelRatio || 1 : Math.min(window.devicePixelRatio || 1, slowPhone ? SLOW_DPR : 2));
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
      if (hands) layers.glow.prepareHand();
    };
    // The blast's sprites are made now, before anything moves.
    warmSprites([kitGlow(0), kitGlow(3), ...[1, 2, 3, 4].map(vaultLight)]);
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(warm, { timeout: 1500 }) : null;
    const timer = idle === null ? setTimeout(warm, 300) : null;
    return () => {
      if (idle !== null) cancelIdleCallback(idle);
      if (timer !== null) clearTimeout(timer);
      air.current = null;
      // Their screen-sized buffers go now rather than whenever the canvases are collected: Rip
      // another mounts a fresh stage on the tap's frame.
      for (const layer of [layers.glow, layers.smoke]) layer.dispose();
    };
  }, []);

  // Cached steel: the frame's and the door's engraving, redrawn only when the size changes.
  const cache = useRef<{ key: string; frame: HTMLCanvasElement | null; door: HTMLCanvasElement | null }>({ key: '', frame: null, door: null });
  const doorKey = useRef('');
  /** What the under canvas was last drawn from (see draw). */
  const underDrawn = useRef('');
  /** The tint the wash's sprite was last drawn in. */
  const washDrawn = useRef('');
  /** What the door's warm face was last painted from (it's painted only once the countdown warms it). */
  const doorHotKey = useRef('');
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
      const step = ts / 1000 - clock.current;
      // A gap (a hidden tab, a long task) says nothing about how fast this phone draws.
      if (!slow.current.on && step > 0 && step < 0.12) {
        slow.current.mean += (step - slow.current.mean) * 0.06;
        slow.current.on = slow.current.mean > SLOW_FRAME;
        if (slow.current.on && !frozen) {
          slowPhone = true;
          // The steel is engraved again at that size: only while the door is still shut, never mid-blast.
          const { shakeAt } = timelineRef.current;
          if (shakeAt === null || vt() < shakeAt - 0.3) dprRef.current = Math.min(dprRef.current, SLOW_DPR);
        }
      }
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
    // While the pull is out (or the door is held), keep the held countdown written ahead.
    if ((!pulled || (hands && releaseAt === null)) && !frozen && t > horizon - 5) setHorizon(t + 30);

    // Beats.
    if (haptics && !frozen) {
      for (const b of tl.beats) {
        if (b.at > fired.current.beat && b.at <= t) fireBeat(b.beat);
      }
    }
    fired.current.beat = Math.max(fired.current.beat, t);
    if (tl.finishedAt !== null && t >= tl.finishedAt && !fired.current.opened) {
      fired.current.opened = true;
      setAtRest(true);
      queueMicrotask(() => onOpenedRef.current?.());
    }

    const v = (name: TrackName) => tl.tracks[name].value(t);
    if (hands && !frozen && !failed) prompt(tl, t);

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
    // Under the finger the whole vault gives a little: a door this heavy is pressed, not tapped.
    const push = v('push') * (1 - 0.022 * v('press'));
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

    /**
     * The camera on the compositor: a canvas drawn once at drawD (its pixels don't change when the
     * vault is pushed, shaken or rattled) and moved and scaled by a transform.
     */
    const camera = (el: HTMLElement | null, span: number, extra = '') => {
      const side = drawD * span;
      put(el, 'width', `${side}px`);
      put(el, 'height', `${side}px`);
      put(el, 'transform', `translate(${ox}px,${oy}px) scale(${S * (d / drawD)})${extra} translate(${-side / 2}px,${-side / 2}px)`);
    };
    /** Sizes a vault-sized canvas's pixels and clears it, origin at its center; null when nothing changed. */
    const local = (c: HTMLCanvasElement | null, span: number, res: number) => {
      if (!c) return null;
      const pw = Math.round(drawD * span * res);
      if (c.width !== pw || c.height !== pw) {
        c.width = pw;
        c.height = pw;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, pw);
      ctx.setTransform(res, 0, 0, res, pw / 2, pw / 2);
      return ctx;
    };

    // The wash: the tier's light on the stage behind the vault. A small soft sprite, redrawn only
    // when the light changes colour; its strength is the canvas's opacity.
    const wash = v('wash');
    const washEl = washRef.current;
    if (washEl) {
      const key = tint.map((c) => c.toFixed(2)).join(',');
      if (washDrawn.current !== key) {
        washDrawn.current = key;
        washEl.width = WASH_PX;
        washEl.height = WASH_PX;
        const ctx = washEl.getContext('2d');
        if (ctx) drawWash(ctx, WASH_PX, tint);
      }
      const side = d * WASH_SPAN;
      put(washEl, 'width', `${side}px`);
      put(washEl, 'height', `${side}px`);
      put(washEl, 'transform', `translate(${ox}px,${oy}px) scale(${S}) translate(${-side / 2}px,${-side / 2}px)`);
      const wo = Math.max(0, Math.min(1, wash * opacity));
      put(washEl, 'opacity', wo.toFixed(3));
      put(washEl, 'visibility', wo > 0.002 ? 'visible' : 'hidden');
    }

    // Under: the frame, the interior, the lip. None of it moves on its own, so it's redrawn only
    // when something it's drawn from changes; the camera moves it without a repaint.
    const hinges = v('hinges');
    const scorch = v('scorch');
    const underEl = underRef.current;
    camera(underEl, UNDER_SPAN);
    put(underEl, 'opacity', String(opacity));
    const underRes = frozen ? dpr * S : dpr;
    // Its colour in steps too small to see: a repaint of all of it for every picture of a fade is what a phone drops.
    const inside = tint.map((c) => Math.round(c * 16) / 16) as RGB;
    const underKey = [dpr, drawD.toFixed(1), underRes.toFixed(3), hinges.toFixed(3), scorch.toFixed(3), light.toFixed(3), inside.join(','), finish.id, cache.current.key, frozen ? t : ''].join('|');
    if (underKey !== underDrawn.current) {
      const under = local(underEl, UNDER_SPAN, underRes);
      if (under) {
        underDrawn.current = underKey;
        drawFrameBody(under, drawD, hinges, scorch, reduced, frozen ? undefined : (cache.current.frame ?? undefined), finish);
        drawInterior(under, drawD, light, inside);
        drawLip(under, drawD);
      }
    }

    if (byHand) bolts();

    // First Light: the light in their hand, and how far it has got with the pull.
    const glow = hands ? moveLight() : null;

    // The vault's light and smoke.
    const a = air.current;
    const airScale = frozen ? dpr : ((window.devicePixelRatio || 1) >= 3 ? AIR_SCALE_DENSE : AIR_SCALE) * (slow.current.on ? 0.65 : 1);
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
        else if (!glow) a.glow.clear();
        if (glow && glow.haze > 0.003) a.glow.drawHand({ ...frame }, { x: glow.x, y: glow.y, amount: glow.haze, tint: glow.tint, item: glow.photo }, W, glowOn);
        else if (glow && !glowOn) a.glow.clear();
        a.smoke.draw({ ...frame, blast: det === null ? 30 : Math.min(t - det, 30), smoke: v('smoke') }, W);
      } else {
        a.glow.clear();
        a.smoke.clear();
      }
      put(glowRef.current, 'visibility', glowOn || (atmosphere && glow && glow.haze > 0.003) ? 'visible' : 'hidden');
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
      const from = hands ? LOOK_SCALE : 0.82;
      const fScale = from + (hero - from) * f;
      const bob = bobNow();
      lastBob.current = bob;
      const offY = d * (0.05 + (-0.012 - 0.05) * f) + d * (0.012 - 0.024 * bob);
      const e = v('exit');
      // Kept: picked up a little, and set down with its weight on the shelf that has just been lit.
      if (!settled) settledAt.current = null;
      else settledAt.current ??= at;
      const raised = settled !== 'kept' || reduced || settledAt.current === null ? 0 : keyframes(0, [
        { kind: 'cubic', to: 1, duration: 0.2 },
        { kind: 'cubic', to: 0, duration: 0.13 },
        { kind: 'cubic', to: 0.12, duration: 0.07 },
        { kind: 'cubic', to: 0, duration: 0.08 },
      ], at - settledAt.current);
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
      const ty = oy + S * (ey + eScale * offY - 0.05 * d * raised) - A * (bh / 2);
      put(bottle, 'width', `${bw}px`);
      put(bottle, 'height', `${bh}px`);
      put(bottle, 'transform', `matrix(${A},0,0,${A},${tx},${ty})`);
      const op = v('silhouette') * (1 - e) * opacity;
      const rest = settledRef.current;
      if (rest) {
        // Round the item itself, not its photo's margins, where its cutout is known.
        const s = relight.current?.subject?.box ?? { x: 0, y: 0, w: 1, h: 1 };
        put(rest, 'width', `${bw * s.w}px`);
        put(rest, 'height', `${bh * s.h}px`);
        put(rest, 'transform', `matrix(${A},0,0,${A},${tx + A * bw * s.x},${oy + S * offY - A * (bh / 2) + A * bh * s.y})`);
      }
      put(bottle, 'opacity', String(Math.max(0, Math.min(1, op))));
      // Without its own lit surface (relight.ts), the photo itself comes up as the light goes over it.
      const rev = Math.max(0, Math.min(1, Math.max(v('revealed'), glow && glow.plain ? glow.found * 0.85 * Math.min(1, glow.amount * 2.5) : 0)));
      // A silhouette until the reveal, then lit: a CSS brightness (a colour matrix on the GPU),
      // and no filter at all once it's lit. Stepped to 1/60 so a still frame writes nothing.
      // Found by hand, it is already half seen: the vault's light takes it up from there.
      const from0 = glow && !glow.plain && v('revealed') > 0 ? 0.34 : 0;
      const lift = rev >= 1 ? 'none' : `brightness(${(Math.round((from0 + (1 - from0) * rev) * 60) / 60).toFixed(3)})`;
      put(bottle, 'filter', lift);
      // In the dark the pull is its lit surface alone (relight.ts draws all of it, unlit parts too):
      // the picture under it is a black shape nobody can see, and the costliest layer on the stage.
      const covered = glow !== null && !glow.plain && !frozen && v('revealed') <= 0;
      put(bottle, 'visibility', op > 0.001 && !covered ? 'visible' : 'hidden');
      // The light behind it: a soft ellipse in the vault's light, moved with the bottle.
      const halo = haloRef.current;
      if (halo) {
        const hw = bw * 1.7;
        const hh = bh * 1.35;
        put(halo, 'width', `${hw}px`);
        put(halo, 'height', `${hh}px`);
        put(halo, 'transform', `matrix(${A},0,0,${A},${tx - (A * (hw - bw)) / 2},${ty - (A * (hh - bh)) / 2})`);
        const q = tint.map((c) => Math.round(c * 40) / 40) as RGB;
        put(halo, 'background', `radial-gradient(closest-side, ${rgba(q, 0.5)}, ${rgba(q, 0.16)} 55%, ${rgba(q, 0)})`);
        const ho = Math.max(0, Math.min(1, op * (0.75 - 0.4 * rev)));
        put(halo, 'opacity', ho.toFixed(3));
        put(halo, 'visibility', ho > 0.002 ? 'visible' : 'hidden');
      }
      const g = reduced ? null : Math.round(v('glint') * 100) / 100;
      if (g !== glint.current && (g === null || g > 0 || glint.current !== null)) glint.current = g;
      glintRef.current?.set(glint.current);
    }

    // The door: painted cool and (once the countdown starts) warm, at drawD, only when one of the
    // things it's drawn from changes; the countdown's warming is the warm face's opacity, and
    // the camera and the flight are a transform.
    const door = doorRef.current;
    if (door) {
      const E = drawD;
      const p = v('doorFlight');
      const fade = 1 - Math.min(Math.max((p - 0.4) / 0.6, 0), 1);
      const doorOpacity = v('doorOpacity') * fade * opacity;
      put(door, 'opacity', String(Math.max(0, doorOpacity)));
      put(door, 'visibility', doorOpacity > 0.001 ? 'visible' : 'hidden');
      // Blown off: up and to the left, spinning, tipping away (rotate3d with the door's own
      // perspective, as SwiftUI's rotation3DEffect).
      const flight = p > 0 && !reduced
        ? ` translate(${-E * 0.25 * p}px,${-E * 0.55 * p}px) scale(${1 + 2.6 * p}) rotate(${220 * p}deg) perspective(${E * 2}px) rotate3d(1,0.3,0,${-38 * p}deg)`
        : glow && glow.lean
          ? ` perspective(${E * 2.4}px) ${glow.lean}`
          : '';
      camera(door, DOOR_SPAN, flight);
      if (glow) shine(glow, doorOpacity * (p > 0 ? 0 : 1), E);
      const heat = Math.max(0, Math.min(1, v('heat')));
      const hot = doorHotRef.current;
      put(hot, 'opacity', heat.toFixed(3));
      put(hot, 'visibility', heat > 0.002 ? 'visible' : 'hidden');
      if (doorOpacity > 0.001) {
        const litAt = tl.litAt.value(t);
        const s: DoorState = {
          arcs: [v('arc0'), v('arc1'), v('arc2')],
          heat: 0,
          lit: v('lit'),
          popAge: litAt === null || t - litAt > 0.45 ? null : t - litAt,
          finish,
          tell: Math.max(0, v('tell')),
          tellColor: vaultLight(rank ?? 0),
        };
        const res = frozen ? dpr * S : dpr * 1.15;
        const q = (x: number) => (Math.round(x * 150) / 150).toFixed(4);
        const key = `${finish.id}|${q(s.tell!)}|${E.toFixed(1)}|${res.toFixed(3)}|${s.arcs.map((x) => x.toFixed(3)).join(',')}|${q(s.lit)}|${s.popAge?.toFixed(3)}`;
        const base = frozen ? undefined : (cache.current.door ?? undefined);
        if (key !== doorKey.current) {
          doorKey.current = key;
          const ctx = local(doorCoolRef.current, DOOR_SPAN, res);
          if (ctx) drawDoor(ctx, E, s, base);
        }
        if (heat > 0.002 && key !== doorHotKey.current) {
          doorHotKey.current = key;
          const ctx = local(hot, DOOR_SPAN, res);
          if (ctx) drawDoor(ctx, E, { ...s, heat: 1 }, base);
        }
      }
    }

    // The charges and the blast, on one stage-sized canvas (the charges are thrown in from off
    // the vault, the sparks fly past it): their bodies and smoke in plain paint, their light
    // added on top, within the canvas.
    const fxCtx = lazy(fxRef);
    const minesOn = v('mines');
    const hot = v('hot') > 0.5;
    const charge = v('charge');
    const mineSize = d * VaultMetrics.mine;
    const placed: { i: number; led: number; place: (ctx: CanvasRenderingContext2D) => void }[] = [];
    for (let i = 0; i < 3; i++) {
      const progress = reduced ? 1 : Math.min(Math.max(v(`throw${i}` as TrackName), 0), 1);
      const away = 1 - progress;
      const mineOpacity = Math.min(1, progress * 6) * minesOn * (reduced ? Math.max(0, v(`throw${i}` as TrackName)) : 1);
      if (mineOpacity <= 0.001) continue;
      const biteAt = tl.bites[i] ?? null;
      const bite = biteAt === null || t < biteAt ? 1 : keyframes(1, [
        { kind: 'cubic', to: 0.9, duration: 0.035 },
        { kind: 'spring', to: 1, duration: 0.32, ...SPRING_BOUNCY },
      ], t - biteAt);
      const angle = (VaultMetrics.knobAngles[i]! * Math.PI) / 180;
      const [kx, ky] = VaultMetrics.knob(i, d);
      placed.push({
        i,
        led: v(`led${i}` as TrackName),
        place: (ctx) => {
          ctx.save();
          ctx.translate(kx + Math.cos(angle) * d * 0.8 * away, ky + Math.sin(angle) * d * 0.8 * away);
          ctx.scale(1 + 2.3 * away, 1 + 2.3 * away);
          ctx.rotate((-80 * away * Math.PI) / 180);
          ctx.scale(bite, bite);
          ctx.globalAlpha = mineOpacity;
        },
      });
    }
    if (placed.length > 0) {
      const fx = fxCtx();
      if (fx) {
        for (const m of placed) {
          m.place(fx);
          drawMine(fx, mineSize, m.led, hot);
          fx.restore();
        }
        fx.globalCompositeOperation = 'lighter';
        for (const m of placed) {
          m.place(fx);
          drawMineGlow(fx, mineSize, m.led, hot);
          drawChargeRing(fx, mineSize, charge);
          fx.restore();
        }
        fx.globalCompositeOperation = 'source-over';
      }
    }

    const det = tl.detonatedAt.value(t);
    const blasting = det !== null && tl.exploding.value(t) && !reduced && t - det < 2;
    if (det !== null && blasting) {
      const fx = fxCtx();
      if (fx) {
        const e = t - det;
        drawExplosionSmoke(fx, d, e, CHAIN_STAGGER);
        fx.globalCompositeOperation = 'lighter';
        drawExplosionFire(fx, d, e, CHAIN_STAGGER);
        fx.globalCompositeOperation = 'source-over';
      }
    }
    const ring = v('ring');
    if (tl.ringOn.value(t) && ring < 1) {
      const fx = fxCtx();
      if (fx) {
        fx.globalCompositeOperation = 'lighter';
        drawFlashRing(fx, d * 1.4, Brand.lime, ring);
        fx.globalCompositeOperation = 'source-over';
      }
    }

    // The legendary second vault: vault-sized, on the camera.
    const innerEl = innerRef.current;
    const innerOn = v('inner') > 0.001 && v('innerSwing') < 0.999;
    put(innerEl, 'visibility', innerOn ? 'visible' : 'hidden');
    if (innerOn) {
      camera(innerEl, INNER_SPAN);
      put(innerEl, 'opacity', String(opacity));
      const inner = local(innerEl, INNER_SPAN, frozen ? dpr * S : dpr);
      if (inner) {
        drawInnerDoor(inner, drawD, {
          appear: v('inner'),
          dial: v('innerDial'),
          bolts: v('innerBolts'),
          seam: v('innerSeam'),
          swing: v('innerSwing'),
          light: kitGlow(4, stageLight),
        });
      }
    }

    // Sparks where a charge bites, the tier hairlines, the reveal's bloom and the dust: all within
    // the vault's reach, so vault-sized, on the camera; drawn only while there's something to draw.
    const revealAt = tl.revealAt.value(t);
    // Screen readers hear the pull once it's revealed, not the moment it arrives. (Reduce Motion
    // has no reveal of its own: the pull is there when the opening ends.)
    const shownAt = revealAt ?? (pulled && !failed ? tl.finishedAt : null);
    if (shownAt !== null && t >= shownAt && !announcedRef.current) {
      announcedRef.current = true;
      setAnnounced(true);
      queueMicrotask(() => onRevealed?.());
    }
    const hitAges = tl.hits.value(t).map((h) => (h === null ? null : t - h));
    const pings = tl.pings.value(t).map((p) => ({ age: t - p.at, color: p.color }));
    const sparkEl = sparksRef.current;
    const sparking = tl.particles.value(t) && (revealAt !== null || hitAges.some((a) => a !== null && a < 0.3) || pings.some((p) => p.age < 0.55));
    put(sparkEl, 'visibility', sparking ? 'visible' : 'hidden');
    if (sparking) {
      camera(sparkEl, SPARK_SPAN);
      put(sparkEl, 'opacity', String(opacity));
      const sparks = local(sparkEl, SPARK_SPAN, frozen ? dpr * S : slow.current.on ? 1 : dpr);
      if (sparks) {
        sparks.globalCompositeOperation = 'lighter';
        drawParticles(sparks, drawD, {
          hitAges,
          pings,
          revealAge: revealAt === null ? null : t - revealAt,
          // The reveal's bloom in the vault's light; the tier hairlines keep each rarity's colour.
          revealColor: rarity ? (hands ? handGlow : rarityGlow)(rarityRank(rarity), stageLight) : [1, 1, 1],
          rank: rank ?? 0,
          wall,
        });
      }
    }

    // The stage canvas, when nothing was drawn on it this frame: cleared once, then out of the composite.
    for (const c of [fxRef.current]) {
      if (!c || drawn.has(c) || !inked.current.get(c)) continue;
      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      inked.current.set(c, false);
      put(c, 'visibility', 'hidden');
    }

    put(flashRef.current, 'opacity', String(Math.max(0, v('screenFlash'))));
    if (glow) dark(glow);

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
      style(captionNameRef.current, k2 * stay, reduced ? '' : `translateY(${10 * (1 - k2)}px)`);
      style(captionChipRef.current, Math.min(1, k3) * stay, reduced ? '' : `scale(${0.8 + 0.2 * k3})`);
    }

    /**
     * The bolts: one canvas behind the pull, repainted only while a pair comes on. The flare, the
     * heartbeats and the slow breathing after are its opacity, on the compositor.
     */
    function bolts() {
      const el = boltsRef.current;
      if (!el) return;
      const lit = [v('bolt1'), v('bolt2'), v('bolt3'), v('bolt4')];
      const level = v('bolts');
      const on = lit[0]! > 0.004 && level > 0.004;
      put(el, 'visibility', on ? 'visible' : 'hidden');
      if (!on) return;
      const tier = Math.max(1, tl.boltTier.value(t));
      const key = `${drawD.toFixed(1)}|${tier}|${lit.map((x) => x.toFixed(2)).join(',')}`;
      if (boltsDrawn.current !== key) {
        boltsDrawn.current = key;
        const ctx = local(el, BOLT_SPAN, frozen ? 1 : 0.6);
        if (ctx) drawBolts(ctx, drawD, lit, boltLight(tier));
      }
      camera(el, BOLT_SPAN);
      const breathe = reduced || v('finished') === 0 ? 0 : 0.09 * Math.sin((t - (tl.finishedAt ?? 0)) * 1.5) * v('finished');
      // Behind the pull once it is lit; over the dark while it is still only a shape in it.
      put(el, 'z-index', v('dark') > 0.02 ? '1' : '0');
      put(el, 'opacity', Math.max(0, Math.min(1, 0.8 * level * (1 + breathe) * opacity * (tl.exitKind ? 1 - 0.45 * v('exit') : 1))).toFixed(3));
    }

    /** The bob, which comes to rest as the panel comes up. */
    function bobNow(): number {
      return la && la.bobFrom !== null && !reduced ? la.bobFrom + (1 - la.bobFrom) * la.curve.at(layoutAge) : v('bob');
    }

    /** The bottle's box on the stage right now (px): the same sums as the bottle below. */
    function bottleBox(): Rect {
      const f = v('forward');
      const hero = VaultMetrics.hero + (VaultMetrics.heroTight - VaultMetrics.hero) * tightK;
      const from = hands ? LOOK_SCALE : 0.82;
      const k = S * (from + (hero - from) * f);
      const w = d * box.width * k;
      const h = d * box.height * k;
      const offY = d * (0.05 + (-0.012 - 0.05) * f) + d * (0.012 - 0.024 * bobNow());
      return { x: ox - w / 2, y: oy + S * offY - h / 2, w, h };
    }

    function moveLight() {
      const hf = handFrame.current;
      const l = torch.current;
      const fg = finger.current;
      const elapsed = frozen ? 0 : Math.max(0, at - hf.at);
      hf.at = at;
      const b = bottleBox();
      const looking = tl.lookAt !== null && t >= tl.lookAt - 0.2 && tl.revealAt.value(t) === null;
      const revealed = tl.revealAt.value(t) !== null;
      // Theirs while a finger is down (or a mouse is over it); otherwise its own.
      const theirs = fg.own && fg.on && (fg.down || !fg.touch);
      if (theirs) hf.aloneAt = null;
      else hf.aloneAt ??= at;
      const alone = hf.aloneAt === null ? 0 : at - hf.aloneAt;
      const mouseIdle = !fg.touch && !fg.down && looking && at - fg.movedAt > LOOK_IDLE * 1.6;
      let tx = ox;
      let ty = oy;
      let response = 0.45;
      // The automatic sweep follows elapsed time. At low frame rates a 50ms cap made
      // the light trail its path and underexpose the pull until the timeout.
      const manual = theirs && !mouseIdle;
      const dt = Math.min(looking && !manual ? 0.2 : 0.05, elapsed);
      if (manual) {
        // On the pull, the light sits above the fingertip: a finger mustn't cover what it lights.
        const lift = fg.touch && tl.detonatedAt.value(t) !== null ? LIFT : 0;
        tx = fg.x;
        ty = fg.y - lift;
        response = THEIRS;
      } else if (looking) {
        const wait = fg.touch && fg.own ? LOOK_IDLE : LOOK_IDLE * 0.4;
        // How long it has been searching by itself: a still mouse counts from when it went still.
        const by = mouseIdle ? at - fg.movedAt - LOOK_IDLE * 1.6 : alone - wait;
        const age = t - Math.max(tl.lookAt!, frozen ? 0 : t - Math.max(0, by));
        if (mouseIdle || alone > wait || frozen) {
          const s = searchPath(b, frozen ? t - tl.lookAt! : Math.max(0, age));
          tx = s.x;
          ty = s.y;
          response = 0.3;
        } else {
          tx = l.x;
          ty = l.y;
        }
      } else if (revealed) {
        // Let go of, it drifts over the pull like a lamp left swinging.
        tx = b.x + b.w * (0.5 + 0.42 * Math.sin(t * 0.7));
        ty = b.y + b.h * (0.2 + 0.08 * Math.sin(t * 0.43));
        response = 0.9;
      } else {
        // At rest on the shut door: a slow, small wander round the dial.
        tx = ox + d * 0.16 * Math.sin(t * 0.9);
        ty = oy - d * 0.1 + d * 0.07 * Math.sin(t * 1.3);
      }
      if (frozen) l.place(tx, ty);
      else l.follow(tx, ty, dt, response);

      const amount = v('hand');
      if (looking && tl.lookAt !== null && t >= tl.lookAt && foundAt === null) {
        const age = t - tl.lookAt;
        const late = wait.current.on === 'look' && wait.current.seen > LOOK_LIMIT;
        const over = wait.current.on === 'look' && wait.current.seen > LOOK_LIMIT + 0.6;
        if (frozen) {
          l.reset();
          for (let q = 0; q < age; q += 0.05) {
            l.place(searchPath(b, q).x, searchPath(b, q).y);
            l.expose(b, 0.05, d * POOL_LOOK * 0.8, 3.4);
          }
          l.place(tx, ty);
        } else {
          // Alone, it's a little quicker than a hand; past the limit, it floods.
          const rate = (quick ? 6.5 : 3.4) * (manual ? 1 : 1.35) * (late ? 8 : 1);
          l.expose(b, dt, d * POOL_LOOK * (quick ? 1 : 0.8) * (late ? 4 : 1), rate);
          const got = l.found / FOUND_AT;
          // Each quarter of it found is felt in the fingertip.
          const q = Math.min(3, Math.floor(got * 4));
          if (q > hf.quarter) {
            hf.quarter = q;
            if (haptics) Haptics.lightCatch(q);
          }
          // And heard: a glass rim under the light, rising as more of it is found.
          if (haptics) Sounds.hold('light-hum', 0.3 * amount * Math.min(1, l.onto * 1.6), 1 + 0.5 * Math.min(1, got));
          // A finger held in a far corner can keep even the flood off it: then it is simply found.
          if (got >= 1 || over) setFoundAt((was) => was ?? t + AFTER);
        }
      }
      if ((foundAt !== null || skipAt !== null || failed) && hf.humming) Sounds.stop('light-hum', 0.12);
      hf.humming = looking && foundAt === null && skipAt === null;
      const found = Math.min(1, l.found / FOUND_AT);
      const heat = Math.max(0, Math.min(1, v('heat')));
      const r = relight.current;
      const ready = !!r?.ok;
      const s = r?.subject?.box ?? { x: 0, y: 0, w: 1, h: 1 };
      const photo = { x: b.x + b.w * s.x, y: b.y + b.h * s.y, w: b.w * s.w, h: b.h * s.h };
      // The door leans towards the finger that presses it.
      const press = v('press');
      const nx = Math.max(-1, Math.min(1, (l.x - ox) / (d / 2)));
      const ny = Math.max(-1, Math.min(1, (l.y - oy) / (d / 2)));
      const lean = press > 0.001 && tl.detonatedAt.value(t) === null ? `rotateX(${(-5 * ny * press).toFixed(2)}deg) rotateY(${(5 * nx * press).toFixed(2)}deg)` : '';
      return {
        x: l.x,
        y: l.y,
        amount,
        found,
        photo,
        lean,
        plain: !ready,
        tint: (revealed ? tint : [1, 0.985, 0.96]) as RGB,
        /** The lit smoke: the dark's own. It gives way as the vault lights up, or the two burn white. */
        haze: tl.detonatedAt.value(t) !== null ? amount * v('dark') * 0.62 * (1 - 0.8 * Math.min(1, Math.max(v('light') * 1.6, v('surge')))) : 0,
        pool: d * (tl.detonatedAt.value(t) !== null ? POOL_LOOK : POOL_DOOR * (1 + 0.55 * heat)),
      };
    }

    /** The light on the shut door: the engraving under it, and the lathe's sheen turned to face it. */
    function shine(g: NonNullable<typeof glow>, opacityNow: number, E: number) {
      const el = sheenRef.current;
      const on = g.amount * opacityNow;
      put(el, 'visibility', on > 0.01 ? 'visible' : 'hidden');
      if (!el || on <= 0.01) return;
      put(el, 'opacity', on.toFixed(3));
      const res = Math.min(dpr, 1.5);
      const key = `${E.toFixed(1)}|${res}|${finish.id}`;
      if (metal.current?.key !== key) {
        const make = (paint: (c: CanvasRenderingContext2D) => void) => {
          const c = document.createElement('canvas');
          c.width = c.height = Math.ceil(E * DOOR_SPAN * res);
          const x = c.getContext('2d');
          if (x) {
            x.setTransform(res, 0, 0, res, c.width / 2, c.height / 2);
            paint(x);
          }
          return c;
        };
        metal.current = { key, glints: make((c) => drawDoorGlints(c, E, finish)), sheen: make((c) => drawSheen(c, E)) };
      }
      const k = S * (d / E);
      const lx = (g.x - ox) / k;
      const ly = (g.y - oy) / k;
      // Repainted only for a step the eye could see: a held finger is nearly still, and this is the
      // opening's biggest repaint.
      const was = `${key}|${lx.toFixed(0)}|${ly.toFixed(0)}|${Math.round(g.pool / 3)}`;
      if (handFrame.current.glints === was) return;
      handFrame.current.glints = was;
      const ctx = local(el, DOOR_SPAN, res);
      if (!ctx) return;
      const side = E * DOOR_SPAN;
      ctx.drawImage(metal.current.glints, -side / 2, -side / 2, side, side);
      ctx.save();
      ctx.rotate(Math.atan2(ly, lx));
      // Dead over the center there is no side to face: the sheen fades out as the light gets there.
      ctx.globalAlpha = Math.min(1, Math.hypot(lx, ly) / (E * 0.12));
      ctx.drawImage(metal.current.sheen, -side / 2, -side / 2, side, side);
      ctx.restore();
      cutToLight(ctx, lx, ly, (g.pool * 1.75) / k);
    }

    /** The dark itself, the pull's lit surface over it, and the light's own small flame. */
    function dark(g: NonNullable<typeof glow>) {
      const veil = veilRef.current;
      const depth = v('dark');
      put(veil, 'visibility', depth > 0.004 ? 'visible' : 'hidden');
      if (veil && depth > 0.004) {
        if (veil.width !== VEIL_PX) {
          veil.width = veil.height = VEIL_PX;
          const ctx = veil.getContext('2d');
          if (ctx) drawVeil(ctx, VEIL_PX);
        }
        const reach = Math.hypot(W, H) + 40;
        // With the light out there is no hole in the dark.
        const R = Math.max(reach / VEIL_SPAN, g.pool);
        put(veil, 'transform', `translate(${(g.x - VEIL_PX / 2).toFixed(1)}px,${(g.y - VEIL_PX / 2).toFixed(1)}px) scale(${((2 * R * VEIL_SPAN) / VEIL_PX).toFixed(4)})`);
        put(veil, 'opacity', (depth * 0.95).toFixed(3));
      }

      const r = relight.current;
      const el = relightRef.current;
      const rev = Math.max(0, Math.min(1, v('revealed')));
      const there = v('silhouette') * (1 - v('exit')) * opacity;
      // In the dark it is the pull; once the vault lights it, only the catches of light stay on it.
      const show = Math.max(0, 1 - rev * 1.4);
      const strength = g.amount * (tl.exitKind ? 0 : 1);
      const up = !!r?.ok && there > 0.01 && (show > 0.001 || strength > 0.02);
      put(el, 'visibility', up ? 'visible' : 'hidden');
      if (r && el && up) {
        // Sized once for the search and scaled by the compositor as it comes forward.
        // (From drawD, as the bottle: `d` changes every frame of the panel's rise.)
        const base = Math.max(1, drawD * box.height * LOOK_SCALE);
        const w0 = (base * g.photo.w) / g.photo.h;
        r.resize(w0, base, slow.current.on ? 1.5 : Math.min(dpr * 1.5, 3));
        put(el, 'width', `${w0}px`);
        put(el, 'height', `${base}px`);
        put(el, 'transform', `translate(${g.photo.x}px,${g.photo.y}px) scale(${g.photo.h / base})`);
        put(el, 'opacity', Math.min(1, there).toFixed(3));
        r.draw({ u: (g.x - g.photo.x) / g.photo.w, v: (g.y - g.photo.y) / g.photo.h, hand: strength, tint: v('ignite') > 0 ? [...tint] : [...g.tint], show, ignite: v('ignite'), exposure: torch.current.exposure });
      }

      // With their light out the hole in the dark closes too.
      const shut = tl.lookAt !== null && t > tl.lookAt ? depth * Math.max(0, 1 - g.amount * 2.5) : 0;
      put(shutRef.current, 'opacity', shut.toFixed(3));
      put(shutRef.current, 'visibility', shut > 0.004 ? 'visible' : 'hidden');

      const ember = emberRef.current;
      const flame = g.amount * depth;
      put(ember, 'visibility', flame > 0.01 ? 'visible' : 'hidden');
      if (ember && flame > 0.01) {
        if (ember.width !== EMBER_PX * 2) {
          ember.width = ember.height = EMBER_PX * 2;
          const ctx = ember.getContext('2d');
          const img = softSprite([1, 0.97, 0.9], true);
          if (ctx && img) {
            ctx.globalAlpha = 0.4;
            ctx.drawImage(img, 0, 0, EMBER_PX * 2, EMBER_PX * 2);
            ctx.globalAlpha = 1;
            ctx.drawImage(img, EMBER_PX - 9, EMBER_PX - 9, 18, 18);
          }
        }
        const breathe = 1 + 0.08 * Math.sin(t * 2.1);
        put(ember, 'transform', `translate(${(g.x - EMBER_PX / 2).toFixed(1)}px,${(g.y - EMBER_PX / 2).toFixed(1)}px) scale(${breathe.toFixed(3)})`);
        put(ember, 'opacity', flame.toFixed(3));
      }
    }

    // Still: the bottle has gone, the light has settled and the vault isn't changing size.
    const ex = exitAt;
    const layoutDone = !la || la.still || layoutAge >= la.curve.duration;
    still.current = !frozen && !loops && ex !== null && t >= ex.at + EXIT_SETTLE && layoutDone;
  }

  /** First Light: starts and lets go by itself when nobody does, and says what a hand can do next. */
  function prompt(tl: VaultTimeline, t: number) {
    // Skipped, refused or shown: there is nothing left to do by hand.
    const over = skipAt !== null || failed || announcedRef.current;
    const w = wait.current;
    const on = over
      ? null
      : pressAt === null
        ? 'press'
        : releaseAt === null
          ? tl.armedAt !== null && t >= tl.armedAt ? 'letGo' : null
          : tl.lookAt !== null && t >= tl.lookAt && foundAt === null ? 'look' : null;
    w.seen = on !== w.on ? 0 : w.seen + Math.min(LONGEST_LOOK, Math.max(0, clock.current - w.at));
    w.on = on;
    w.at = clock.current;
    if (over) {
      /* no prompt, and no press of its own */
    } else if (on === 'press' && w.seen > (quick ? PRESS_IDLE_QUICK : PRESS_IDLE)) {
      setPressAt((was) => was ?? t + AFTER);
      setReleaseAt((was) => was ?? t + AFTER);
    } else if (on === 'letGo' && w.seen > HOLD_LIMIT) setReleaseAt((was) => was ?? t + AFTER);
    let next: Cue = null;
    if (over) next = null;
    else if (pressAt === null) next = t > 0.5 ? 'hold' : null;
    else if (releaseAt === null) next = tl.armedAt !== null && t > tl.armedAt + 0.15 && pulled ? 'letGo' : null;
    else if (tl.lookAt !== null && t > tl.lookAt && foundAt === null && !(finger.current.own && finger.current.down)) next = 'look';
    // Someone on their second pack knows.
    if (quick && next !== 'hold') next = null;
    if (handFrame.current.cue !== next) {
      handFrame.current.cue = next;
      setCue(next);
    }
  }

  /** The pull's own height over its width (its cutout's, where that's known). */
  function tallness(): number {
    const c = relight.current?.subject?.box ?? { w: 1, h: 1 };
    return (box.height * c.h) / (box.width * c.w);
  }

  const label = useMemo(() => {
    if (!item || !rarity || !announced) return 'Opening the vault';
    return `Vault open. ${fullItemLabel(item)}, ${rarity[0]!.toUpperCase()}${rarity.slice(1)}`;
  }, [item, rarity, announced]);

  const [announcement, setAnnouncement] = useState('');
  const readyToAnnounce = announced && (props.valueReady ?? true);
  const latestReveal = useRef({ item, rarity, retailValue: props.retailValue, sellOffer: props.sellOffer });
  latestReveal.current = { item, rarity, retailValue: props.retailValue, sellOffer: props.sellOffer };
  useEffect(() => {
    if (!readyToAnnounce) {
      setAnnouncement('');
      return;
    }
    const { item: revealedItem, rarity: revealedRarity, retailValue, sellOffer } = latestReveal.current;
    if (!revealedItem || !revealedRarity) {
      setAnnouncement('');
      return;
    }
    const parts = [`Vault open. ${fullItemLabel(revealedItem)}, ${revealedRarity[0]!.toUpperCase()}${revealedRarity.slice(1)}.`];
    if (retailValue) parts.push(`Retail value ${retailValue}.`);
    if (sellOffer) parts.push(`Sell back ${sellOffer}.`);
    setAnnouncement(parts.join(' '));
  }, [readyToAnnounce]);

  const R = Math.max(size.w, size.h) * 0.85;
  const brand = item ? brandOf(item) : null;
  // The name's brand line in the kit's glow, not the rarity hue (that stays on the chip).
  const highlight = rarity ? kitGlow(rarityRank(rarity), stageLight) : ([1, 1, 1] as RGB);

  return (
    <>
    {/* Said once the reveal has played (a label change alone isn't announced). Outside the
        role="img" picture: screen readers skip everything inside an image, live regions too. */}
    <p className="visually-hidden" aria-live="polite">
      {readyToAnnounce ? announcement : ''}
    </p>
    <div
      ref={stageRef}
      className={`vault-stage${hands ? ' by-hand' : ''}${foundAt === null && releaseAt !== null && skipAt === null && !failed && !announced ? ' searching' : ''}`}
      style={stageLight === 'vanity' ? { background: VanityStage.ground } : undefined}
      onClick={hands ? undefined : skip}
      onPointerDown={hands ? onDown : undefined}
      onPointerMove={hands ? onMove : undefined}
      onPointerUp={hands ? onUp : undefined}
      onPointerCancel={hands ? onUp : undefined}
      onPointerLeave={hands ? onLeave : undefined}
      onContextMenu={hands ? (e) => e.preventDefault() : undefined}
    >
      {/* The stage as one picture. Beside the live item, not round it: nothing inside a picture can be reached. */}
      <div className="vault-said" role="img" aria-label={label} />
      <div ref={probeRef} className="vault-probe" aria-hidden="true" />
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
      <canvas ref={washRef} className="vault-local" aria-hidden="true" />
      <canvas ref={underRef} className="vault-local" aria-hidden="true" />
      <canvas ref={glowRef} className="vault-layer" aria-hidden="true" />
      {byHand && <canvas ref={boltsRef} className="vault-local" aria-hidden="true" />}
      <div ref={haloRef} className="vault-halo" aria-hidden="true" />
      <div ref={bottleRef} className="vault-bottle">
        {item && <ItemVisual item={item} boxed onUnboxed={onUnboxed} glintRef={glintRef} live={atRest && !loops && !frozen && (!exit || liveUp.current) ? LIVE_ROOM : null} onLive={onLive} style={{ width: '100%', height: '100%' }} />}
      </div>
      {settled && (
        <div ref={settledRef} className={`vault-settled ${settled}`} aria-hidden="true">
          {settled === 'kept' ? (
            <>
              <i className="shelf-glow" />
              <i className="shelf" />
            </>
          ) : (
            <ShippingBox tall={tallness()} />
          )}
        </div>
      )}
      <canvas ref={smokeRef} className="vault-layer" aria-hidden="true" />
      <canvas ref={innerRef} className="vault-local" aria-hidden="true" />
      <div ref={doorRef} className="vault-door" aria-hidden="true">
        <canvas ref={doorCoolRef} />
        <canvas ref={doorHotRef} />
        {hands && <canvas ref={sheenRef} />}
      </div>
      <canvas ref={fxRef} className="vault-layer" aria-hidden="true" />
      {hands && (
        <>
          <canvas ref={veilRef} className="vault-veil" aria-hidden="true" />
          <div ref={shutRef} className="vault-shut" aria-hidden="true" />
          <canvas ref={relightRef} className="vault-local" aria-hidden="true" />
          <canvas ref={emberRef} className="vault-ember" aria-hidden="true" />
        </>
      )}
      <canvas ref={sparksRef} className="vault-local" aria-hidden="true" />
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
              {brand}
            </div>
          )}
          <FitName ref={captionNameRef} text={nameOf(item)} />
          <div ref={captionChipRef} className="vault-caption-chip">
            <RarityChip rarity={rarity} onStage stamp />
          </div>
        </div>
      )}
      {hands && (
        <div className="vault-cue" style={{ top: target.captionTop }} aria-hidden="true">
          {(['hold', 'letGo', 'look'] as const).map((c) => (
            <span key={c} className={cue === c && !failed ? 'on' : undefined}>
              {CUES[c]}
            </span>
          ))}
        </div>
      )}
      <div ref={flashRef} className="vault-flash" aria-hidden="true" />
    </div>
    </>
  );
}

/** The box going round it: the front, the lid and side it folds from, then the tape. 100 wide, as tall as the pull. */
function ShippingBox({ tall }: { tall: number }) {
  const h = 100 * tall;
  const [l, r, t, b] = [-8, 108, -0.02 * h, 1.025 * h];
  const [dx, dy] = [13, 0.045 * h];
  const mid = (l + r) / 2;
  return (
    <svg viewBox={`0 0 100 ${h}`}>
      <path className="box-face" d={`M${l} ${t}H${r}V${b}H${l}Z`} />
      <path pathLength={1} d={`M${l} ${b}V${t}H${r}V${b}Z`} />
      <path pathLength={1} d={`M${l} ${t}L${l + dx} ${t - dy}H${r + dx}L${r} ${t}`} />
      <path pathLength={1} d={`M${r + dx} ${t - dy}V${b - dy}L${r} ${b}`} />
      <path pathLength={1} className="box-tape" d={`M${mid + dx + 5} ${t - dy}L${mid + 5} ${t}V${t + 0.09 * h}H${mid - 5}V${t}L${mid + dx - 5} ${t - dy}`} />
    </svg>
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
