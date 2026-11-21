/**
 * PackTheme from PackArt.swift: the visual identity of a pack tier. Packs are physical objects
 * (gift boxes), so they look the same in light and dark mode. One saturated colour per pack:
 * The standard palette runs copper, cobalt, emerald, gold; rose (For Her) runs lilac, peony, ruby, plum.
 */
import type { PackPalette } from '../api/types';
import { BLACK, hex, mix, WHITE, type RGBA } from './color';

export interface PackTheme {
  /** The box: its lit face, its colour, and its shadow side. */
  light: RGBA;
  base: RGBA;
  deep: RGBA;
  /** Stamped metal: the seal, rules and small type. */
  foil: RGBA;
  foilLight: RGBA;
  /** The pack's name. */
  ink: RGBA;
  /** Small type stamped on the lid. */
  mark: RGBA;
  /** The dark panel a pack is shown on, tinted toward its colour. */
  panelTop: RGBA;
  panelBottom: RGBA;
  /** The card's mark, stamped in the seal: 2, J, K, A. */
  numeral: string;
  /** The satin band round the box (foil unless the box itself is foil). */
  band: RGBA;
  bandLight: RGBA;
  /** The printed plate behind the bottle on the front. */
  plate: RGBA;
}

function theme(
  light: number,
  base: number,
  deep: number,
  foil: number,
  foilLight: number | RGBA,
  ink: number,
  mark: number,
  panelTop: number,
  panelBottom: number,
  numeral: string,
  ribbon?: [number, number],
): PackTheme {
  const fl = typeof foilLight === 'number' ? hex(foilLight) : foilLight;
  const d = hex(deep);
  return {
    light: hex(light),
    base: hex(base),
    deep: d,
    foil: hex(foil),
    foilLight: fl,
    ink: hex(ink),
    mark: hex(mark),
    panelTop: hex(panelTop),
    panelBottom: hex(panelBottom),
    numeral,
    band: ribbon ? hex(ribbon[0]) : hex(foil),
    bandLight: ribbon ? hex(ribbon[1]) : fl,
    plate: mix(d, BLACK, 0.62),
  };
}

const cache = new Map<string, PackTheme>();

/** `PackTheme.forTier(tier, palette:)`. Tiers: minis (2), starter (J, the default), core (K), elite (A). Unknown palettes draw as standard. */
export function packTheme(tier: string, palette: PackPalette = 'standard'): PackTheme {
  const key = `${palette}:${tier.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const t = make(tier.toLowerCase(), palette);
  cache.set(key, t);
  return t;
}

function make(tier: string, palette: PackPalette): PackTheme {
  if (palette === 'rose') {
    switch (tier) {
      case 'minis':
        return theme(0xc3a4f6, 0x8f68d8, 0x40247c, 0xede3fb, WHITE, 0xfbf8ff, 0xede3fb, 0x130e1e, 0x08060d, '2');
      case 'elite':
        return theme(0x9a4fb0, 0x561f68, 0x230a2c, 0xe3bd72, 0xfbe8bd, 0xf6e5c8, 0xe3bd72, 0x120916, 0x070309, 'A');
      case 'core':
        return theme(0xe04a5f, 0xa5122e, 0x4c0613, 0xe8c582, 0xfbebc4, 0xfbefe0, 0xe8c582, 0x18070a, 0x0a0304, 'K');
      default:
        return theme(0xf58fb4, 0xdb4c83, 0x7b1b43, 0xfbe1ea, WHITE, 0xfff6f9, 0xfbe1ea, 0x1c0c13, 0x0c0508, 'J');
    }
  }
  switch (tier) {
    case 'minis':
      return theme(0xe58a4b, 0xb4541e, 0x5b2409, 0xf2d2b0, 0xfff1e2, 0xfff4ea, 0xf2d2b0, 0x1a100a, 0x0a0604, '2');
    case 'elite':
      // The one box with dark type and a dark band: it is gold all over.
      return theme(0xf7de8e, 0xcb9b31, 0x94691a, 0xffe9a6, 0xfffbea, 0x1c1405, 0x2b1e05, 0x15110a, 0x070604, 'A', [0x1d1608, 0x6a5526]);
    case 'core':
      return theme(0x35a877, 0x0c6b48, 0x04301f, 0xdcc88a, 0xfbf0c8, 0xf3eedc, 0xdcc88a, 0x08160f, 0x030906, 'K');
    default:
      return theme(0x5b86f2, 0x1f49c2, 0x0a1e5e, 0xcbd6ee, 0xf4f7ff, 0xf2f5ff, 0xcbd6ee, 0x0b1020, 0x05070f, 'J');
  }
}

