/**
 * The W, as the Wildcard Brand Kit v1 draws it (06_Stamps_Submarks/W_Glyph/*.svg): in a 240×240
 * square, one polyline through (48, 76.8) (76.8, 166.8) (120, 112.8) (163.2, 166.8) (192, 76.8),
 * stroke 30, round joins and caps. Normalised here to the square (x/240, y/240, stroke 0.125).
 * Every W drawn in code (the pack lid, the vault's hub and its inner door) is this one, scaled.
 * iOS WildMark (VaultArt.swift) uses the same numbers.
 */
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const W_GLYPH = {
  points: [
    [48 / 240, 76.8 / 240],
    [76.8 / 240, 166.8 / 240],
    [120 / 240, 112.8 / 240],
    [163.2 / 240, 166.8 / 240],
    [192 / 240, 76.8 / 240],
  ] as const,
  stroke: 30 / 240,
};

/**
 * The stroked glyph's bounds in the square (caps and joins included): 0.1375…0.8625 across,
 * 0.2575…0.7575 down, so 0.725 × 0.5 of the square, centred on (0.5, 0.5075).
 */
const HALF = W_GLYPH.stroke / 2;
const XS = W_GLYPH.points.map(([x]) => x);
const YS = W_GLYPH.points.map(([, y]) => y);
const BOUNDS = { x0: Math.min(...XS) - HALF, x1: Math.max(...XS) + HALF, y0: Math.min(...YS) - HALF, y1: Math.max(...YS) + HALF };
const GLYPH_W = BOUNDS.x1 - BOUNDS.x0;
const GLYPH_H = BOUNDS.y1 - BOUNDS.y0;

/** The box the W has always been drawn into: `width` across, 0.647 × `width` down. */
const BOX_ASPECT = 0.647;

/**
 * Strokes the W centred on (cx, cy), scaled to fit a `width` × 0.647·`width` box (the hand-drawn
 * W's box before the kit, so every caller keeps its layout).
 */
export function strokeWildMark(ctx: Ctx, cx: number, cy: number, width: number, style: string | CanvasGradient) {
  const side = Math.min(width / GLYPH_W, (width * BOX_ASPECT) / GLYPH_H);
  const ox = cx - side * (BOUNDS.x0 + GLYPH_W / 2);
  const oy = cy - side * (BOUNDS.y0 + GLYPH_H / 2);
  ctx.beginPath();
  W_GLYPH.points.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(ox + x * side, oy + y * side);
    else ctx.lineTo(ox + x * side, oy + y * side);
  });
  ctx.lineWidth = W_GLYPH.stroke * side;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = style;
  ctx.stroke();
}
