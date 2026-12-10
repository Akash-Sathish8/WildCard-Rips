/**
 * TiltMotion.swift for the web: a -1…1 lean on each axis, smoothed, that slides the light across
 * the pack and turns it a little.
 *
 * - Phones: the device's orientation, relative to how it was held when the page opened. iOS
 *   Safari only reports it after the user grants motion access, and that can only be asked from
 *   a gesture, so the first tap on the page asks.
 * - Mouse and trackpad: where the pointer is over the element.
 * - Reduce Motion: no tilt at all (TiltMotion isn't started).
 */
import { useEffect, type RefObject } from 'react';

export interface Tilt {
  x: number;
  y: number;
}

/** TiltMotion: ±0.5 rad (≈28.6°) of roll or pitch is a full lean. */
const FULL_LEAN_DEG = (0.5 * 180) / Math.PI;
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
/**
 * Below this a new goal is sensor noise, not a lean: a phone held still reports ±0.1° (≈0.0035),
 * which would keep the loop running forever. 0.01 is ≈0.3°, well under a visible lean.
 */
const DEADBAND = 0.01;
/** Close enough to the goal to stop: 0.005 of a full lean is 0.04° of box turn. */
const SETTLE = 0.005;

type PermissionedOrientation = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

/**
 * Leans `target`: writes the smoothed tilt to its `--tilt-x` and `--tilt-y` (-1…1) once a frame,
 * for its CSS to read; nothing re-renders. `paused` (say, while the rip covers the page) stops it
 * where it is.
 *
 * `apply`, if given, takes the tilt instead of the custom properties: it can set `transform` on
 * just the elements that lean, so a frame restyles those and not everything under `target`.
 */
export function useTilt(target: RefObject<HTMLElement | null>, paused = false, apply?: (t: Tilt) => void): void {
  useEffect(() => {
    const el = target.current;
    if (!el || paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const cleanups: (() => void)[] = [];
    let disposed = false;
    const current: Tilt = apply
      ? { ...(lastTilt.get(el) ?? { x: 0, y: 0 }) }
      : {
          x: parseFloat(el.style.getPropertyValue('--tilt-x')) || 0,
          y: parseFloat(el.style.getPropertyValue('--tilt-y')) || 0,
        };
    let goal: Tilt = { ...current };

    // One loop eases toward the latest goal: TiltMotion's per-sample low-pass (0.85 / 0.15 at
    // 60 Hz), scaled by the time since the last frame so it settles alike at any refresh rate.
    let frame = 0;
    let last = 0;
    const run = (ts: number) => {
      const dt = last ? Math.min(0.1, (ts - last) / 1000) : 1 / 60;
      last = ts;
      const keep = Math.pow(0.85, dt * 60);
      current.x = current.x * keep + goal.x * (1 - keep);
      current.y = current.y * keep + goal.y * (1 - keep);
      const settled = Math.abs(current.x - goal.x) < SETTLE && Math.abs(current.y - goal.y) < SETTLE;
      if (settled) {
        current.x = goal.x;
        current.y = goal.y;
      }
      if (apply) {
        apply(current);
        lastTilt.set(el, { ...current });
      } else {
        el.style.setProperty('--tilt-x', current.x.toFixed(4));
        el.style.setProperty('--tilt-y', current.y.toFixed(4));
      }
      frame = settled ? 0 : requestAnimationFrame(run);
      if (settled) last = 0;
    };
    const aim = (to: Tilt) => {
      if (Math.abs(to.x - goal.x) < DEADBAND && Math.abs(to.y - goal.y) < DEADBAND) return;
      goal = to;
      if (!frame) frame = requestAnimationFrame(run);
    };
    cleanups.push(() => cancelAnimationFrame(frame));

    if (fine) {
      // The pointer leans the box toward itself. The element's box is read once per hover, not
      // on every move (the loop's writes would make each read a fresh layout).
      let rect: DOMRect | null = null;
      const onEnter = () => {
        rect = el.getBoundingClientRect();
      };
      const forget = () => {
        rect = null;
      };
      const onMove = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        rect ??= el.getBoundingClientRect();
        aim({
          x: clamp(((e.clientX - rect.left) / rect.width) * 2 - 1),
          y: clamp(((e.clientY - rect.top) / rect.height) * 2 - 1),
        });
      };
      const onLeave = () => {
        rect = null;
        aim({ x: 0, y: 0 });
      };
      el.addEventListener('pointerenter', onEnter);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerleave', onLeave);
      window.addEventListener('scroll', forget, { passive: true, capture: true });
      window.addEventListener('resize', forget);
      cleanups.push(() => {
        el.removeEventListener('pointerenter', onEnter);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerleave', onLeave);
        window.removeEventListener('scroll', forget, { capture: true });
        window.removeEventListener('resize', forget);
      });
    } else if (typeof DeviceOrientationEvent !== 'undefined') {
      let reference: { beta: number; gamma: number } | null = null;
      const onOrientation = (e: DeviceOrientationEvent) => {
        if (e.beta == null || e.gamma == null) return;
        reference ??= { beta: e.beta, gamma: e.gamma };
        aim({
          x: clamp((e.gamma - reference.gamma) / FULL_LEAN_DEG),
          y: clamp((e.beta - reference.beta) / FULL_LEAN_DEG),
        });
      };
      const listen = () => {
        window.addEventListener('deviceorientation', onOrientation);
        cleanups.push(() => window.removeEventListener('deviceorientation', onOrientation));
      };
      const DOE = DeviceOrientationEvent as PermissionedOrientation;
      if (typeof DOE.requestPermission === 'function') {
        // iOS Safari: motion access needs a user gesture, so ask when the pack itself is tapped
        // (never on a tap elsewhere, such as Rip pack, where a system prompt would be a surprise).
        // If it was granted before, the call resolves at once without a prompt.
        const host = target.current;
        const ask = () => {
          host?.removeEventListener('pointerup', ask);
          DOE.requestPermission!()
            .then((state) => {
              if (state === 'granted' && !disposed) listen();
            })
            .catch(() => undefined);
        };
        host?.addEventListener('pointerup', ask);
        cleanups.push(() => host?.removeEventListener('pointerup', ask));
      } else {
        listen();
      }
    }
    return () => {
      disposed = true;
      cleanups.forEach((c) => c());
    };
    // `apply` is read through a ref by callers that rebuild it each render; it isn't a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, paused]);
}

/** Where each `apply` caller's element was left, so a pause and resume carries on from there. */
const lastTilt = new WeakMap<HTMLElement, Tilt>();
