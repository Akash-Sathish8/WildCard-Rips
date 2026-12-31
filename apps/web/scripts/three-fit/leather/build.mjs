/** One spec (specs.mjs, in pixels of the photo) to an item's JSON and pictures. */
import { below, bled, close, curve, distance, filled, flipped, grow, hexAt, inset, inside, leather, maskOf, metalIn, outline, rect, sew, straight, stroke, trace, without } from './kit.mjs';

const CARDS = ['#b9bec8', '#23262d', '#8d7a55', '#5c6470'];
const BRANDS = ['Kate Spade New York', 'Coach', 'M-Clip', 'Theodore Leather', 'Christian Louboutin', 'Ferragamo', 'Givenchy', 'Longchamp', 'Marc Jacobs', 'Mulberry', 'Tory Burch', 'Valentino Garavani', 'Amiri', 'Balenciaga', 'Bottega Veneta', 'Brunello Cucinelli', 'Burberry', 'Dolce & Gabbana', 'Johnston & Murphy', 'Montblanc', 'Sandro', 'Tumi', 'Versace'];

const METAL = { dark: { color: '#3a3b3e', metal: 0.8, rough: 0.35 }, brass: { color: '#b8914a', metal: 0.85, rough: 0.32 }, gold: { color: '#b8914a', metal: 0.85, rough: 0.32 }, silver: { color: '#b9bbbf', metal: 0.9, rough: 0.3 }, bright: { color: '#6d7076', metal: 0.8, rough: 0.35 } };

const size = (l) => Math.abs(l.reduce((n, p, i) => { const q = l[(i + 1) % l.length]; return n + p[0] * q[1] - q[0] * p[1]; }, 0));

export function build({ id, title }, raw, s) {
  const img = s.corners ? straight(raw, s.corners, ...s.size) : raw;
  // A strip the cut-out has eaten into, taken from the other side.
  if (s.mend) for (let y = 0; y < img.h; y++) for (let x = 0; x < s.mend; x++) for (let c = 0; c < 4; c++) img.d[(y * img.w + x) * 4 + c] = img.d[(y * img.w + img.w - 1 - x) * 4 + c];
  // Part of a piece the cut-out lost, taken from its other half.
  if (s.twin) {
    const { box: [x0, y0, x1, y1], axis } = s.twin;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 4; c++) img.d[(y * img.w + x) * 4 + c] = img.d[(y * img.w + Math.round(2 * axis - x)) * 4 + c];
  }
  const { w, h } = img;
  const u = 4000 / h;
  const X = (x) => Math.round((x - w / 2) * u), Y = (y) => Math.round((h - y) * u);
  /** Outlines run anticlockwise, y up; a hole the other way. */
  const path = (pts, hole = false) => {
    const area = pts.reduce((n, p, i) => { const q = pts[(i + 1) % pts.length]; return n + p[0] * q[1] - q[0] * p[1]; }, 0);
    const loop = area > 0 !== hole ? [...pts].reverse() : pts;
    let [px, py] = [0, 0];
    return loop.map(([x, y], i) => {
      const d = i ? `${X(x) - px} ${Y(y) - py} ` : `M${X(x)} ${Y(y)}l`;
      [px, py] = [X(x), Y(y)];
      return d;
    }).join('').trimEnd().replaceAll(' -', '-') + 'Z';
  };
  const cm = (s.across ?? w) / s.wide;
  /** Centimetres of depth to units. */
  const deep = (v) => Math.round(v * cm * u);
  const shape = (o) => (Array.isArray(o) ? o : o.line ? curve([...o.line, o.line[0]], 5).slice(0, -1) : inset(outline(o.quad ? new Uint8Array(w * h) : maskOf(img, o.box, o.thin), w, h, o), o.trim ?? 0));
  const whole = s.corners && !s.outline ? rect(1, 1, w - 1, h - 1, s.round ?? 10) : s.outline ? shape(s.outline) : inset(outline(maskOf(img, s.body, s.thin), w, h, s), s.trim ?? 2);
  const [left, right, top, foot] = [Math.min(...whole.map((p) => p[0])), Math.max(...whole.map((p) => p[0])), Math.min(...whole.map((p) => p[1])), Math.max(...whole.map((p) => p[1]))];
  const plates = [], goods = {}, more = [];
  const plate = (loop, z, d, extra = {}, to = plates) => to.push({ path: typeof loop === 'string' ? loop : path(loop), z: Math.round(z), deep: Math.round(d), ...extra });
  const back = s.behind ? flipped(straight(raw, s.behind, w, h)) : leather(img, s.patch, w, h, { full: (s.patch[2] - s.patch[0]) * 1.6 > w, tiled: Math.min(s.patch[2] - s.patch[0], s.patch[3] - s.patch[1]) >= 130, ...s.leather });
  const spec = {};
  /** How far the front stands out, for what is set on it. */
  let face = 0;
  let rim = whole;

  /** A row of teeth along the outline, clockwise from one place on it to another. */
  const teeth = (from, to, tooth = 'gold') => {
    const n = whole.length, near = (q) => whole.reduce((b, p, i) => (Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.hypot(whole[b][0] - q[0], whole[b][1] - q[1]) ? i : b), 0);
    // Straight sides have points only at their ends: more, so a zip can end part way.
    const run = [from];
    for (let i = (near(from) + 1) % n, k = 0; k < n; i = (i + 1) % n, k++) {
      const p = whole[i];
      if (Math.hypot(p[0] - to[0], p[1] - to[1]) < 8) break;
      if (i === (near(to) + 1) % n && k) break;
      run.push(p);
    }
    run.push(to);
    const line = inset(run, 0.045 * cm);
    line[0] = [run[0][0], line[1][1]];
    line[line.length - 1] = [line.at(-2)[0], run.at(-1)[1]];
    return { line: line.map(([x, y]) => [X(x), Y(y), 0]), pitch: deep(0.085), size: [deep(0.075), deep(0.13), deep(0.3)], ...(METAL[tooth] ?? { color: tooth, rough: 0.5 }) };
  };

  if (s.slots) {
    const step = 42, slots = s.slots.map((p) => curve(p));
    plate(whole, 0, 70, { round: 24, photo: true });
    slots.forEach((edge, i) => plate(below(whole, edge), step * (i + 1), 40, { round: 10, photo: true }));
    face = step * slots.length;
    // A pocket of its own on the back.
    const lip = s.lip ?? 0.2;
    const rear = [[0, top + (foot - top) * lip], [w, top + (foot - top) * lip]];
    plate(below(whole, rear), -66, 34, { round: 10 });
    stroke(back, rear.map(([x, y]) => [x, y - 1.5]), 1.6, [0, 0, 0], 0.3);
    stroke(back, rear.map(([x, y]) => [x, y + 2]), 0.9, [255, 255, 255], 0.16);
    const half = Math.min(8.56 * cm, (right - left) * 0.88) / 2, mid = (left + right) / 2;
    slots.forEach((edge, i) => {
      // The lowest the edge comes over the card; a straight edge may have no point of its own there.
      const at = (x) => { const k = Math.max(1, edge.findIndex((p) => p[0] >= x)), [a, b] = [edge[k - 1], edge[k]]; return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); };
      const y = Math.max(at(mid - half), at(mid + half), ...edge.filter((p) => Math.abs(p[0] - mid) < half).map((p) => p[1])) + h * 0.03;
      plate(rect(mid - half, y, mid + half, Math.min(foot - h * 0.03, y + 5.4 * cm), 0.3 * cm), 14 + step * i, 11, { round: 4, color: CARDS[i % 4], on: 'cards' });
    });
    Object.assign(spec, { slide: 1500, pull: true });
  }

  // Two leaves on a rolled spine at the left.
  if (s.fold) {
    const { thick = 1.1, color = '#1d1d1f', count = 4, step } = s.fold;
    const T = deep(thick), r = T / 2, leaf = T * 0.42, cx = left + r / u;
    const cover = below(whole.map(([x, y]) => [y, x]), [[top, cx], [foot, cx]]).map(([y, x]) => [x, y]);
    const second = step ? cover.map(([x, y]) => [x - (x > (left + right) / 2 ? step : 0), y]) : cover;
    plate(cover, r, leaf, { round: Math.min(45, leaf / 3), photo: true, on: 'cover' });
    plate(second, -r + leaf, leaf, { round: Math.min(45, leaf / 3) });
    plate(inset(second, 6), -r + leaf + 10, 24, { round: 6, color });
    spec.spine = { x: X(cx), z: 0, r: Math.round(r), foot: Y(foot - 2), top: Y(top + 2) };
    spec.inside = { box: [X(cx + r / u + 4), Y(foot - 0.035 * h), X(right - (step ?? 0) - 0.03 * w), Y(top + 0.035 * h)], count, color, cover: Math.round(r - leaf - 2), back: Math.round(-r + leaf + 12) };
    face = r;
  }

  // Two covers with a zip between them. `base` is the whole silhouette, `panel` the cover in front of it.
  if (s.zip) {
    const { panel, from, to, tooth = 'gold', thick = 1.2, puff = 0.2, tape = '#17181a' } = s.zip;
    const T = deep(thick), front = shape(panel);
    plate(whole, T * 0.2, T * 0.4, { round: 14, photo: !s.zip.plain, color: tape, rough: 0.9 });
    if (puff) goods.puffs = [{ path: path(front), edge: Math.round(T * 0.17), front: Math.round(T * puff), back: 0, run: deep(0.9), z: Math.round(T * 0.33) }, { path: path(front), edge: Math.round(T * 0.17), front: 0, back: Math.round(T * puff), run: deep(0.9), z: Math.round(-T * 0.33) }];
    else {
      plate(front, T * 0.5, T * 0.34, { round: 24, photo: true });
      plate(front, -T * 0.16, T * 0.34, { round: 24 });
    }
    face = T * (0.5 + puff);
    for (const edge of s.zip.pockets ?? []) {
      face += deep(0.08);
      plate(below(front, curve(edge)), face, deep(0.08) + 6, { round: 10, photo: true });
    }
    rim = front;
    goods.zips = [teeth(from, to, tooth)];
  }

  // Soft all round, like a filled pouch.
  if (s.cushion) {
    const { edge, front, rear = front, run, from, to, tooth } = s.cushion;
    goods.puffs = [{ path: path(whole), edge: deep(edge), front: deep(front), back: deep(rear), run: deep(run) }];
    face = deep(edge + front);
    if (from) goods.zips = [teeth(from, to, tooth)];
  }

  // Leather over leather: flaps, tabs. Each lies on the last.
  if (s.layers) {
    const T = deep(s.thick ?? 1.4);
    plate(whole, 0, T, { round: Math.round(Math.min(T * 0.4, 9 * u)), photo: true });
    for (const l of s.layers) {
      face += deep(l.up ?? 0.16);
      const loop = l.above ? below(shape(l), curve(l.above), true) : l.below ? below(whole, curve(l.below), true) : l.line ? curve(l.line, 6) : shape(l);
      plate(loop, face, deep(l.up ?? 0.16) + 10, { round: 16, photo: true });
    }
  }

  for (const p of (s.plates ?? []).filter((q) => q.on)) {
    const loop = p.line ? (p.sharp ? p.line : curve([...p.line, p.line[0]], 5).slice(0, -1)) : shape(p);
    plate(loop, face + deep(p.deep), deep(p.deep) + 8, { round: p.bevel ?? 12, photo: true, ...p.look, ...(s.fold && { on: 'cover' }) });
    if (p.under) face += deep(p.deep);
  }

  // Metal letters and badges, by their colour.
  for (const e of s.metal ?? []) {
    const m = metalIn(img, e.box, e.is, e.close);
    const loops = trace(m, w, h, e.eps ?? 0.6, true).filter((l, i, all) => l.length > 3 && size(l) > size(all[0]) * (e.least ?? 0.012));
    const holes = loops.filter((l) => loops.some((o) => o !== l && inside(o, ...l[0])));
    const up = deep(e.up ?? 0.14);
    plate(loops.map((l) => path(l, holes.includes(l))).join(''), face + up, up + (e.sunk ?? 8), { round: Math.round(up * 0.4), photo: true, ...(METAL[e.is] ?? { color: '#4a1d18', rough: 0.6 }), ...e.look, ...(s.fold && { on: 'cover' }) });
  }

  // What hangs off it, with the photo in front and its own colour behind.
  let clean = img;
  const hang = [];
  for (const p of s.hang ?? []) {
    let loop;
    if (p.line) {
      // Only what the photo has there: air inside a ring stays air.
      const has = maskOf(img), hole = p.hole && filled([curve([...p.hole, p.hole[0]], 5)], w, h);
      loop = trace(filled([curve([...p.line, p.line[0]], 5)], w, h).map((v, i) => (v && has[i] && !hole?.[i] ? 1 : 0)), w, h, 0.7, true);
    }
    else {
      const body = grow(filled([p.off ? shape(p.off) : whole], w, h), w, h, p.gap ?? 1);
      const m = maskOf(img, p.box).map((v, i) => (v && !body[i] ? 1 : 0));
      loop = trace(m, w, h, 0.7, true);
      if (p.one) loop = loop.slice(0, 1);
    }
    const holes = loop.filter((l) => loop.some((o) => o !== l && inside(o, ...l[0])));
    plate(loop.map((l) => path(l, holes.includes(l))).join(''), p.z === undefined ? face + deep(0.05) + deep(p.up ?? 0.25) : deep(p.z), deep(p.up ?? 0.25), { round: Math.round(Math.min(deep(p.up ?? 0.25) * 0.35, 2 * u)), photo: true, ...(METAL[p.is] ?? { color: p.is, rough: 0.6 }) }, more);
    hang.push(...loop.filter((l) => !holes.includes(l)));
  }
  if (s.hang?.some((p) => p.over)) {
    const m = grow(filled(s.hang.filter((p) => p.over).map((p) => curve([...p.line, p.line[0]], 5)), w, h), w, h, s.wipe ?? 5);
    const body = filled([rim], w, h), edge = distance(body, w, h, 1);
    clean = without(img, m.map((v, i) => (v && edge[i] < 3 ? 1 : 0)), s.patch, body);
    goods.photo = `${id}-whole.skin.webp`;
  }

  if (s.bend) {
    const r = deep(s.bend / 2), line = Array.from({ length: 41 }, (_, i) => { const a = Math.PI / 2 + (i / 40) * Math.PI; return [Math.round(X(left) + r + r * Math.cos(a)), Math.round(r * Math.sin(a))]; });
    goods.bends = [{ line, y: [Y(foot), Y(top)], thick: deep(s.sheet), color: '#c9cbd0', metal: 0.6, rough: 0.35 }];
  }
  for (const p of (s.plates ?? []).filter((q) => !q.on)) {
    const loops = (p.loops ?? (p.line && [p.line]))?.map((l) => curve([...l, l[0]], 5).slice(0, -1)) ?? [shape(p)];
    plate(loops.map((l, i) => path(l, i > 0)).join(''), deep(p.z), deep(p.deep), { round: p.bevel ?? 12, photo: p.photo ?? true, ...p.look, ...(p.lean && { lean: [p.lean[0], Y(p.lean[1])] }) }, p.lean ? more : plates);
  }
  if (more.length) goods.more = more;
  Object.assign(goods, typeof s.goods === 'function' ? s.goods({ X, Y, deep, goods, face, w, h }) : s.goods);
  if (s.thread) sew(back, close(inset(rim, s.inset ?? 12)), s.thread, s.stitch);
  const name = `${id}.skin.webp`;
  return {
    json: {
      v: 1, id, category: 'wallets', title, brand: BRANDS.find((b) => title.startsWith(b)) ?? null, heightCm: Math.round((h / cm) * 10) / 10, flags: [], width: Math.round(w * u), left: Math.round((-w / 2) * u),
      ...(s.view && { camera: { angles: s.view } }),
      wallet: { type: { value: s.fold ? 'bifold' : 'card holder' }, fold: { value: s.fold ? 'left' : 'none' }, texture: { value: 'other' }, leather: s.patch ? hexAt(img, s.patch) : '#aaaaaa' },
      skin: { file: name, back: `${id}-back.skin.webp` },
      leaves: { plates, ...spec },
      ...(Object.keys(goods).length && { goods }),
    },
    pictures: { [name]: bled(clean, null, s.rim), [`${id}-back.skin.webp`]: s.behind ? bled(back) : back, ...(goods.photo && { [goods.photo]: bled(img, null, 1.5) }) },
  };
}
