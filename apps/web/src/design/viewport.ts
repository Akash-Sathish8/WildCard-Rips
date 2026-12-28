import { useEffect, useState } from 'react';

/**
 * `--sheet-scale` on the root: (W - 16) / W, the scale a medium sheet is drawn at so it sits 8pt
 * in from both sides of the screen (components.css, .sheet.detent-medium).
 *
 * CSS can't divide a length by a length, and the trig way round it,
 * tan(atan2(100vw - 16px, 100vw)), came out as -0.1465 in Safari 26.5 on a 402pt iPhone (it read
 * atan2's degrees as radians). A negative scale gave every medium sheet no height: Provable Odds,
 * Pull proof and a transaction's Details dimmed the screen and never showed (12/12 user test,
 * iphone-01). So the number comes from here; the stylesheet carries 0.96 until this has run.
 */
export function sheetScale(width: number): number {
  if (!(width > 16)) return 1;
  return Math.min(1, Math.max(0.9, (width - 16) / width));
}

export function installViewportVars(): void {
  const set = () => document.documentElement.style.setProperty('--sheet-scale', sheetScale(window.innerWidth).toFixed(5));
  set();
  window.addEventListener('resize', set);
}

let probe: HTMLElement | null = null;
/**
 * The screen's height with the browser's bars showing (100svh), in px. Unlike window.innerHeight
 * it doesn't change as Safari's bar tucks away on scroll, so a layout sized from it never jumps
 * under the finger.
 */
export function smallViewportHeight(): number {
  if (typeof document === 'undefined') return 0;
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none';
    document.documentElement.appendChild(probe);
  }
  return probe.offsetHeight || document.documentElement.clientHeight || window.innerHeight;
}

/**
 * How tall the phone shelf can be so the pack's name, price and View pack all land above the tab
 * bar on the first screen. Unbounded, a shelf of width / 1.3 put View pack under the tab bar at
 * 390x660 and hid the price as well at 375x548: Safari's real heights (12/12 user test,
 * first-timer-02). `floor` keeps the box worth looking at on a very short screen.
 */
export function shelfHeight(natural: number, room: number | null, floor = 150): number {
  if (room === null || !(natural > 0)) return natural;
  return Math.min(natural, Math.max(floor, room));
}

/** smallViewportHeight(), kept current across rotations and window resizes. */
export function useSmallViewportHeight(): number {
  const [height, setHeight] = useState(smallViewportHeight);
  useEffect(() => {
    const update = () => setHeight(smallViewportHeight());
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return height;
}

/** A phone screen too short for a large title over the shelf (an iPhone SE in Safari is 548pt tall). */
export const SHORT_SCREEN = 600;

/**
 * Short for its text: an iPhone SE is 34 lines of the root size tall, 27 with larger text, and a 320-wide
 * phone 28. There the pack's picture and name are drawn smaller, so View pack is never what gives way.
 */
export function tightScreen(height: number): boolean {
  if (typeof document === 'undefined') return false;
  return height < 32 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
}
