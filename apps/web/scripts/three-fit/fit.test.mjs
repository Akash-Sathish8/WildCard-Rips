import { describe, expect, it } from 'vitest';
import { keepPrint, traceArt } from './lib/art.mjs';
import { compare } from './lib/compare.mjs';
import { draw } from './lib/draw.mjs';
import { encodePng, hexOf, lab, labPlane } from './lib/image.mjs';
import { fitPerfume, splitParts } from './lib/perfume.mjs';
import { contours, coverage, curvePath, linePath, parsePath, smoothLoop } from './lib/trace.mjs';
import { verdict } from './lib/verdict.mjs';
import { apply, findView, PAD } from './lib/view.mjs';
import { walletType } from './lib/wallet.mjs';

/** A picture from a list of boxes [x0, y0, x1, y1, rgb], later ones on top. */
function picture(w, h, boxes) {
  const d = new Uint8Array(w * h * 4);
  for (const [x0, y0, x1, y1, c] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d.set([...c, 255], (y * w + x) * 4);
  return { w, h, d };
}
const GOLD = [200, 160, 70];
const BLUE = [40, 70, 150];
const WHITE = [240, 240, 240];
// Cap 40-100, collar 100-112, body 112-300, three letters on the body.
const bottle = () =>
  picture(200, 320, [[70, 40, 130, 100, GOLD], [85, 100, 115, 112, [90, 90, 90]], [40, 112, 160, 300, BLUE], [80, 200, 88, 214, WHITE], [94, 200, 102, 214, WHITE], [108, 200, 116, 214, WHITE]]);

describe('tracing', () => {
  it('goes from a disc to curves and back without losing area', () => {
    const f = new Float32Array(80 * 80);
    for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) f[y * 80 + x] = Math.max(0, Math.min(1, 30.5 - Math.hypot(x - 40, y - 40)));
    const curves = smoothLoop(contours(f, 80, 80)[0], 0.3);
    expect(curves.length).toBeLessThan(13);
    const path = curvePath(curves, ([x, y]) => [x * 10, y * 10]);
    const area = coverage(parsePath(path).map((l) => l.map(([x, y]) => [x / 10 + 0.5, y / 10 + 0.5])), 80, 80).reduce((a, b) => a + b, 0);
    expect(area / (Math.PI * 30 ** 2)).toBeGreaterThan(0.98);
    expect(area / (Math.PI * 30 ** 2)).toBeLessThan(1.02);
  });

  it('keeps the hole of a ring', () => {
    const f = new Float32Array(400);
    for (let y = 3; y < 17; y++) for (let x = 3; x < 17; x++) f[y * 20 + x] = x > 6 && x < 13 && y > 6 && y < 13 ? 0 : 1;
    const path = contours(f, 20, 20).map((l) => linePath(l, 0.1, ([x, y]) => [x * 100, y * 100])).join('');
    const cov = coverage(parsePath(path).map((l) => l.map(([x, y]) => [x / 100 + 0.5, y / 100 + 0.5])), 20, 20);
    expect(cov[10 * 20 + 10]).toBe(0);
    expect(cov[4 * 20 + 10]).toBeCloseTo(1, 1);
  });
});

describe('splitting', () => {
  it('finds cap, collar and body', () => {
    const item = fitPerfume(apply(bottle(), findView(bottle(), false).view, PAD));
    expect(item.parts.map((p) => p.kind)).toEqual(['cap', 'collar', 'body']);
    const [cap, collar, body] = item.parts;
    expect(Math.abs(body.top - (188 / 260) * 4000)).toBeLessThan(35);
    expect(Math.abs(collar.top - (200 / 260) * 4000)).toBeLessThan(35);
    expect(cap.width).toBeLessThan(body.width);
    expect(item.symmetry).toBe(1);
  });

  it('is not sure about a plain block', () => {
    expect(splitParts(new Float32Array(200).fill(80), new Array(200).fill(0), new Array(200).fill([50, 0, 0])).confidence).toBeLessThan(0.5);
  });
});

describe('view', () => {
  it('turns a leaning bottle upright', () => {
    const b = bottle();
    const tilted = apply(b, { keep: [0, 200], turn: 3, box: [-20, -20, 220, 340] });
    const { view } = findView(tilted, false);
    expect(Math.abs(view.turn + 3)).toBeLessThan(0.4);
  });

  it('drops a box that stands beside the bottle', () => {
    const { view, flags } = findView(picture(300, 200, [[10, 20, 70, 190, WHITE], [130, 20, 160, 70, GOLD], [110, 70, 180, 190, BLUE]]), false);
    expect(flags).toHaveLength(1);
    expect(view.box[2] - view.box[0]).toBe(70);
  });
});

describe('print', () => {
  it('keeps a row of letters and drops a streak at the side', () => {
    const letter = (x) => ({ id: x, n: 40, x0: x, x1: x + 6, y0: 50, y1: 60 });
    const streak = { id: 1, n: 90, x0: 20, x1: 22, y0: 10, y1: 80 };
    expect(keepPrint([letter(40), letter(50), letter(60), streak], [0, 0, 100, 100]).map((p) => p.id)).toEqual([40, 50, 60]);
  });

  it('traces a label panel and its lettering in their own colours', () => {
    const p = picture(120, 120, [[0, 0, 120, 120, BLUE], [30, 30, 90, 90, WHITE], [45, 55, 51, 65, [10, 10, 10]], [55, 55, 61, 65, [10, 10, 10]], [65, 55, 71, 65, [10, 10, 10]]]);
    const { art } = traceArt(labPlane(p), new Uint8Array(120 * 120).fill(1), 120, 120, [0, 0, 120, 120], ([x, y]) => [x * 10, y * 10]);
    expect(art.map((a) => a.kind)).toEqual(['panel', 'ink']);
    expect(art[0]).toMatchObject({ shape: 'rect', color: hexOf(lab(...WHITE)) });
    expect(parsePath(art[1].path)).toHaveLength(3);
  });
});

describe('scoring', () => {
  it('gives its own redraw high marks and a wrong shape low ones', () => {
    const photo = apply(bottle(), findView(bottle(), false).view, PAD);
    const same = compare(photo, draw(fitPerfume(photo), photo.w, photo.h));
    expect(same.outline).toBeGreaterThan(0.98);
    expect(same.color).toBeLessThan(6);
    expect(same.label).toBeGreaterThan(0.8);
    expect(compare(photo, picture(200, 200, [[0, 0, 200, 200, BLUE]])).outline).toBeLessThan(0.6);
  });

  it('never passes an item it is unsure of', () => {
    const s = { outline: 0.99, color: 3, label: 0.9, missed: 0.01 };
    expect(verdict(s, [])).toBe('pass');
    expect(verdict(s, ['depth unknown'])).toBe('fix');
    expect(verdict({ ...s, outline: 0.8 }, [])).toBe('photo');
  });

  it('writes a PNG any viewer reads', () => {
    expect(encodePng(bottle()).subarray(1, 4).toString()).toBe('PNG');
  });
});

it('reads the wallet type from its name first', () => {
  expect(walletType('Ferragamo Classic Leather Card Case (Nero)', 'bifold', 1.3)).toMatchObject({ value: 'card holder', by: 'name' });
  expect(walletType('Bellroy Hide & Seek', undefined, 1.25)).toMatchObject({ value: 'bifold', by: 'script' });
});
