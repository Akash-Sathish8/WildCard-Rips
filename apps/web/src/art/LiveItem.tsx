/**
 * OWNER: art. An item's 3D model, live: a drag turns it, a cap pulls off, a press sprays, a wallet
 * opens, a box is swiped away. It takes the place of its still without a jump (same pose, same
 * place) and gives its WebGL context back when it goes. Loaded only when an item is opened
 * (ItemVisual's `live`). Anything that goes wrong (no WebGL, offline) leaves the still.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { liveNow } from './liveNow';
import { StageKeys, stageKey } from './StageKeys';
import { type Action, type Place, Stage } from './three/stage';
import { makerOf, type CatalogItem } from './three/generators/catalog';

/** Takes the one before away: only one item is live at a time. */
let leave: (() => void) | null = null;

type Make = NonNullable<Awaited<ReturnType<typeof makerOf>>>;

/** An item's own files, named in its description: its pictures and its mesh. */
const OWN_FILES = /"([\w-]+(?:\.\w+)?\.(?:skin\.webp|mesh\.bin))"/g;

/** What the model is made of, read and ready to build. null: it has no description here, or no maker. */
async function read(model: string, asked: Promise<Response | null> | null): Promise<Make | null> {
  const r = (await asked) ?? (await fetch(`/three-items/${model}.json`));
  if (!r.ok) return null;
  const text = await r.text();
  // Its family's code asks for these only once it is here itself: they are then on their way, or here.
  for (const [, file] of text.matchAll(OWN_FILES)) {
    if (file!.endsWith('.webp')) new Image().src = `/three-items/${file}`;
    else void fetch(`/three-items/${file}`).catch(() => {});
  }
  return makerOf(JSON.parse(text) as CatalogItem);
}

/** The one read ahead of its opening (art/live.ts). Used once: what it made is thrown away with its item. */
let ahead: { model: string; make: Promise<Make | null> } | null = null;
export function prepare(model: string, asked: Promise<Response | null> | null = null): void {
  if (ahead?.model === model) return;
  const make = read(model, asked);
  // Told by whoever takes it; one nobody opens fails quietly.
  make.catch(() => {});
  ahead = { model, make };
}
const take = (model: string): Promise<Make | null> => {
  const ready = ahead?.model === model ? ahead.make : null;
  if (ready) ahead = null;
  // One that failed ahead of time is asked for again.
  return ready ? ready.catch(() => read(model, null)) : read(model, null);
};

/** The code a category's items are built by, as generators/catalog.ts picks it. */
export async function warmFamily(category: string): Promise<void> {
  if (category === 'golf') await import('./three/generators/golf');
  else if (category === 'tech') await import('./three/generators/tech');
  else if (category === 'lego') await import('./three/generators/lego');
  else if (category === 'gaming') await import('./three/generators/gaming');
  else if (category === 'makeup') await Promise.all([import('./three/generators/cases'), import('./three/generators/tubes')]);
  else await Promise.all([import('./three/generators'), import('./three/generators/dressed')]);
}

/**
 * What still moves the page under it (a sheet coming up) has all but ended. A spring is where it
 * belongs well before its time is up: the rest is a pixel or two, which the browser moves by itself.
 */
const LANDED = 0.65;
const AFTER_OFFER_MS = 500;
const settled = (el: HTMLElement, landed: number) =>
  Promise.allSettled(
    document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity && (a.effect as KeyframeEffect | null)?.target?.contains(el))
      .map((a) => {
        const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
        const left = end * landed - Number(a.currentTime ?? 0);
        return Number.isFinite(left) ? Promise.race([a.finished, new Promise((r) => setTimeout(r, Math.max(0, left)))]) : a.finished;
      }),
  );

export default function LiveItem({
  model,
  title,
  boxed,
  present,
  spot,
  style,
  reduced,
  onReady,
  onHint,
  onUnboxed,
}: {
  model: string;
  title: string;
  /** In its box, if it comes in one to be swiped away (LEGO), as after a rip. Otherwise out of it. */
  boxed: boolean;
  /** Shown off once it is there (a bottle just ripped): once round, cap off, a spray. */
  present: boolean;
  /** Where the still is, in this element. */
  spot: Place;
  style: CSSProperties;
  reduced: boolean;
  onReady: (on: boolean) => void;
  onHint?: (hint: string) => void;
  /** Its box is gone and the set is there instead. */
  onUnboxed?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [actions, setActions] = useState<Action[]>([]);
  const at = useRef(spot);
  const hint = useRef(onHint);
  hint.current = onHint;
  const unboxed = useRef(onUnboxed);
  unboxed.current = onUnboxed;

  useEffect(() => {
    const el = host.current!;
    let s: Stage | null = null;
    let nudge = 0;
    let gone = false;
    let shut = boxed;
    let rested = false;
    // Still being read or built: it isn't, then.
    const rest = () => {
      rested = true;
      clearTimeout(nudge);
      s?.rest();
    };
    liveNow.rest = rest;
    const end = () => {
      if (gone) return;
      gone = true;
      clearTimeout(nudge);
      if (leave === end) leave = null;
      delete el.dataset.ready;
      onReady(false);
      hint.current?.('');
      setStage(null);
      if (window.__three === s) delete window.__three;
      if (liveNow.rest === rest) liveNow.rest = null;
      s?.canvas.remove();
      s?.dispose();
    };
    const begin = async () => {
      const make = await take(model);
      await settled(el, boxed ? 1 : LANDED);
      // After a rip the offer is just coming in: building the model then costs a weak phone those frames.
      if (boxed) await new Promise((r) => setTimeout(r, AFTER_OFFER_MS));
      if (gone || rested || !make) return;
      leave?.();
      leave = end;
      const canvas = document.createElement('canvas');
      el.append(canvas);
      s = new Stage(
        canvas,
        reduced,
        () => {
          setActions(s?.item?.actions() ?? []);
          if (el.dataset.ready) hint.current?.(s?.item?.hint() ?? '');
          const box = shut && s?.item?.state().box;
          if (box === 'building' || box === 'opened') {
            shut = false;
            unboxed.current?.();
          }
        },
        end,
        { opened: !boxed },
      );
      s.show(make);
      s.standIn(at.current);
      await s.warm();
      if (gone || rested) return;
      window.__three = s;
      el.dataset.ready = '';
      setStage(s);
      onReady(true);
      s.changed();
      // The part that moves stirs once, unless the player found it first.
      nudge = window.setTimeout(() => (present ? s?.present() : s?.nudge()), present ? 350 : 900);
    };
    begin().catch(end);
    return end;
  }, [model, boxed, present, reduced, onReady]);

  at.current = spot;
  const { x, y, w, h } = spot;
  useEffect(() => stage?.standIn({ x, y, w, h }), [stage, x, y, w, h]);

  return (
    <>
      <div
        ref={host}
        className="live-item"
        style={style}
        tabIndex={stage ? 0 : -1}
        role="application"
        aria-label={`${title} in 3D. Arrow keys turn it, plus and minus zoom, Tab for its parts.`}
        onKeyDown={(e) => stageKey(e, stage)}
      />
      {stage && <StageKeys label={title} actions={actions} press={(a, down) => stage.act(a.id, down)} />}
    </>
  );
}
