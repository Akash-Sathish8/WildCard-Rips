/**
 * OWNER: art. An item's 3D model, live: a drag turns it, a cap pulls off, a press sprays, a wallet
 * opens, a box is swiped away. It takes the place of its still without a jump (same pose, same
 * place) and gives its WebGL context back when it goes. Loaded only when an item is opened
 * (ItemVisual's `live`). Anything that goes wrong (no WebGL, offline) leaves the still.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { StageKeys, stageKey } from './StageKeys';
import { type Action, type Place, Stage } from './three/stage';
import { makerOf, type CatalogItem } from './three/generators/catalog';

/** Takes the one before away: only one item is live at a time. */
let leave: (() => void) | null = null;

/** What still moves the page under it (a sheet coming up) has ended. */
const settled = (el: HTMLElement) =>
  Promise.allSettled(
    document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity && (a.effect as KeyframeEffect | null)?.target?.contains(el))
      .map((a) => a.finished),
  );

export default function LiveItem({
  model,
  title,
  boxed,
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
      s?.canvas.remove();
      s?.dispose();
    };
    const begin = async () => {
      const r = await fetch(`/three-items/${model}.json`);
      const make = r.ok ? await makerOf((await r.json()) as CatalogItem) : null;
      await settled(el);
      if (gone || !make) return;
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
      if (gone) return;
      window.__three = s;
      el.dataset.ready = '';
      setStage(s);
      onReady(true);
      s.changed();
      // The part that moves stirs once, unless the player found it first.
      nudge = window.setTimeout(() => s?.nudge(), 900);
    };
    begin().catch(end);
    return end;
  }, [model, boxed, reduced, onReady]);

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
