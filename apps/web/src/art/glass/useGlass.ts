/**
 * OWNER: art. Runs a GlassLayer for one bottle photo: loads its maps, sizes the canvas, steps the
 * liquid and redraws only while something is moving (tilt, glint, slosh). Idle bottles cost no
 * frames.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { GlassLayer, type GlassInputs } from './GlassLayer';
import { SLOSH_REST, stepSlosh, type SloshState } from './slosh';
import { readableImage, surfaceMaps } from './surfaceCache';

export interface GlassStyle {
  /** Environment light colour, 0…1 (the vault's tier light; a soft studio white in sheets). */
  env: [number, number, number];
  /** How strongly the environment lights the rim. */
  envStrength: number;
  /** 0…1 colour split on highlights (epic and legendary). */
  dispersion: number;
}

export const STUDIO_GLASS: GlassStyle = { env: [0.92, 0.94, 0.96], envStrength: 0.55, dispersion: 0 };

/** What the vault (or anything driving the bottle from outside React) can do to the glass. */
export interface GlassControl {
  /** The glint's sweep position, or null for none. */
  glint(g: number | null): void;
  /** An impulse to the liquid, rad/s: the bottle itself moved suddenly. */
  kick(impulse: number): void;
  /** The environment's light right now (it animates: the vault's tier climb). */
  env(color: [number, number, number], strength: number): void;
}

/** How far the glass leans at full tilt, radians (matches the 7° CSS lean, plus the hand's own). */
const LEAN = 0.32;

export function useGlass(
  canvas: RefObject<HTMLCanvasElement | null>,
  image: HTMLImageElement | null,
  size: { w: number; h: number },
  style: GlassStyle | null,
  tilt: { x: number; y: number },
  reduced: boolean,
  initialGlint: number | null,
): { active: boolean; control: GlassControl } {
  const layer = useRef<GlassLayer | null>(null);
  const [active, setActive] = useState(false);
  const inputs = useRef<GlassInputs>({
    tilt,
    glint: initialGlint,
    surface: 0,
    wave: 0,
    env: style?.env ?? STUDIO_GLASS.env,
    envStrength: style?.envStrength ?? 0,
    dispersion: style?.dispersion ?? 0,
    time: 0,
  });
  const slosh = useRef<SloshState>(SLOSH_REST);
  const pendingKick = useRef(0);
  const frame = useRef(0);
  const last = useRef(0);
  const start = useRef(performance.now());

  // The loop: steps the liquid toward the glass's lean and draws; stops once all is still.
  const tick = useRef<(ts: number) => void>(() => {});
  tick.current = (ts: number) => {
    frame.current = 0;
    const l = layer.current;
    if (!l?.ok) return;
    const dt = last.current ? Math.min(0.1, (ts - last.current) / 1000) : 1 / 60;
    last.current = ts;
    const f = inputs.current;
    if (!reduced) {
      slosh.current = stepSlosh(slosh.current, dt, f.tilt.x * LEAN, pendingKick.current);
      pendingKick.current = 0;
    }
    f.surface = slosh.current.angle;
    f.wave = Math.min(1, Math.abs(slosh.current.velocity) / 1.5);
    f.time = (ts - start.current) / 1000;
    l.draw(f);
    const target = reduced ? 0 : -f.tilt.x * LEAN;
    const moving = Math.abs(slosh.current.velocity) > 0.002 || Math.abs(slosh.current.angle - target) > 0.002;
    if (moving) frame.current = requestAnimationFrame((t) => tick.current(t));
    else last.current = 0;
  };
  const wake = () => {
    if (!frame.current) frame.current = requestAnimationFrame((t) => tick.current(t));
  };

  // The layer lives as long as the canvas and a style do.
  useEffect(() => {
    const el = canvas.current;
    if (!el || !style) return;
    const l = new GlassLayer(el);
    layer.current = l;
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      l.dispose();
      layer.current = null;
      setActive(false);
    };
    // A style turning on or off makes a new layer; its values are read through `inputs`.
  }, [canvas, style !== null]);

  // The photo and its maps.
  useEffect(() => {
    if (!image || !style) return;
    let live = true;
    // WebGL can't take a cross-origin photo without CORS: use the readable copy for the texture.
    void readableImage(image).then(async (source) => {
      if (!source) return;
      const maps = await surfaceMaps(source);
      const l = layer.current;
      if (!live || !maps || !l) return;
      l.load(source, maps);
      setActive(l.ok);
      wake();
    });
    return () => {
      live = false;
    };
  }, [image, style !== null]);

  useEffect(() => {
    const l = layer.current;
    if (!l || size.w <= 0 || size.h <= 0) return;
    l.resize(size.w, size.h, Math.max(1, Math.min(window.devicePixelRatio || 1, 3)));
    wake();
  }, [size.w, size.h, active]);

  useEffect(() => {
    const f = inputs.current;
    f.tilt = reduced ? { x: 0, y: 0 } : tilt;
    if (style) {
      f.env = style.env;
      f.envStrength = style.envStrength;
      f.dispersion = style.dispersion;
    }
    wake();
  }, [tilt.x, tilt.y, reduced, style?.env[0], style?.env[1], style?.env[2], style?.envStrength, style?.dispersion]);

  const control = useRef<GlassControl>({
    glint(g) {
      if (inputs.current.glint === g) return;
      inputs.current.glint = g;
      wake();
    },
    kick(impulse) {
      if (reducedRef.current) return;
      pendingKick.current += impulse;
      wake();
    },
    env(color, strength) {
      const f = inputs.current;
      if (f.env[0] === color[0] && f.env[1] === color[1] && f.env[2] === color[2] && f.envStrength === strength) return;
      f.env = color;
      f.envStrength = strength;
      wake();
    },
  });
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  return { active, control: control.current };
}
