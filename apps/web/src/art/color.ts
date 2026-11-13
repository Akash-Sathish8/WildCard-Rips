/**
 * Colour helpers for the drawn art. Colours are sRGB (Color(hex:) in Theme.swift), and
 * `mix` matches SwiftUI's `Color.mix(with:by:)`, which blends in a perceptual space (OKLab),
 * so `deep.mix(with: .black, by: 0.45)` comes out the same here as on the phone.
 */

/** sRGB components 0…1 plus alpha. */
export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export const hex = (h: number, a = 1): RGBA => ({ r: ((h >> 16) & 0xff) / 255, g: ((h >> 8) & 0xff) / 255, b: (h & 0xff) / 255, a });

export const WHITE: RGBA = { r: 1, g: 1, b: 1, a: 1 };
export const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };

/** The same colour at another opacity (SwiftUI `.opacity(_:)` multiplies). */
export const alpha = (c: RGBA, a: number): RGBA => ({ ...c, a: c.a * a });

/** For canvas and CSS. */
export const css = (c: RGBA): string => {
  const to = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 2550) / 10;
  return `rgb(${to(c.r)} ${to(c.g)} ${to(c.b)} / ${Math.round(Math.min(1, Math.max(0, c.a)) * 1000) / 1000})`;
};

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSRGB = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);

function oklab(c: RGBA): [number, number, number] {
  const r = toLinear(c.r);
  const g = toLinear(c.g);
  const b = toLinear(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, A, B]: [number, number, number], a: number): RGBA {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return {
    r: clamp(toSRGB(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    g: clamp(toSRGB(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    b: clamp(toSRGB(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
    a,
  };
}

/** SwiftUI `a.mix(with: b, by: t)` (perceptual). */
export function mix(a: RGBA, b: RGBA, t: number): RGBA {
  const x = oklab(a);
  const y = oklab(b);
  return fromOklab(
    [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t],
    a.a + (b.a - a.a) * t,
  );
}
