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
import { useEffect, useRef, useState, type RefObject } from 'react';

export interface Tilt {
  x: number;
  y: number;
}

const ZERO: Tilt = { x: 0, y: 0 };
/** TiltMotion: ±0.5 rad (≈28.6°) of roll or pitch is a full lean. */
const FULL_LEAN_DEG = (0.5 * 180) / Math.PI;
const clamp = (v: number) => Math.max(-1, Math.min(1, v));

type PermissionedOrientation = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export function useTilt(target: RefObject<HTMLElement | null>): Tilt {
  const [tilt, setTilt] = useState<Tilt>(ZERO);
  const current = useRef<Tilt>(ZERO);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const cleanups: (() => void)[] = [];
    let disposed = false;
    // Low-pass toward a value, as TiltMotion does per sample (0.85 / 0.15).
    const step = (to: Tilt) => {
      const c = current.current;
      const next = { x: c.x * 0.85 + to.x * 0.15, y: c.y * 0.85 + to.y * 0.15 };
      if (
        Math.abs(next.x - c.x) < 0.0005 &&
        Math.abs(next.y - c.y) < 0.0005 &&
        Math.abs(next.x - to.x) < 0.001 &&
        Math.abs(next.y - to.y) < 0.001
      ) {
        return false;
      }
      current.current = next;
      setTilt(next);
      return true;
    };

    if (fine) {
      // The pointer leans the box toward itself; an animation frame loop eases toward it.
      let goal: Tilt = ZERO;
      let frame = 0;
      const run = () => {
        frame = step(goal) ? requestAnimationFrame(run) : 0;
      };
      const kick = () => {
        if (!frame) frame = requestAnimationFrame(run);
      };
      const onMove = (e: PointerEvent) => {
        const el = target.current;
        if (!el || e.pointerType !== 'mouse') return;
        const r = el.getBoundingClientRect();
        goal = {
          x: clamp(((e.clientX - r.left) / r.width) * 2 - 1),
          y: clamp(((e.clientY - r.top) / r.height) * 2 - 1),
        };
        kick();
      };
      const onLeave = () => {
        goal = ZERO;
        kick();
      };
      const el = target.current;
      el?.addEventListener('pointermove', onMove);
      el?.addEventListener('pointerleave', onLeave);
      cleanups.push(() => {
        el?.removeEventListener('pointermove', onMove);
        el?.removeEventListener('pointerleave', onLeave);
        cancelAnimationFrame(frame);
      });
    } else if (typeof DeviceOrientationEvent !== 'undefined') {
      let reference: { beta: number; gamma: number } | null = null;
      const onOrientation = (e: DeviceOrientationEvent) => {
        if (e.beta == null || e.gamma == null) return;
        reference ??= { beta: e.beta, gamma: e.gamma };
        step({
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
        // iOS Safari: ask on the first tap (a user gesture is required). If it was granted
        // before, the call resolves at once without a prompt.
        const ask = () => {
          window.removeEventListener('pointerup', ask);
          DOE.requestPermission!()
            .then((state) => {
              if (state === 'granted' && !disposed) listen();
            })
            .catch(() => undefined);
        };
        window.addEventListener('pointerup', ask);
        cleanups.push(() => window.removeEventListener('pointerup', ask));
      } else {
        listen();
      }
    }
    return () => {
      disposed = true;
      cleanups.forEach((c) => c());
      current.current = ZERO;
    };
  }, [target]);

  return tilt;
}
