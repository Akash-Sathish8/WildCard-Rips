import { alphaMask, bbox, median, quantile, hexOf, labOfHex, coarseMedian, labPlane, pieces } from './image.mjs';
import { apply, rowSpans, mirrorLine } from './view.mjs';
import { stopsOf } from './perfume.mjs';
import { contours, linePath } from './trace.mjs';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const guess = value => ({ value, by: 'script', confidence: .35 });
const hex = rgb => '#' + rgb.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');

function best(a, b, score) {
  let v = -Infinity, at = Math.round((a + b) / 2);
  for (let i = Math.ceil(a); i <= b; i++) {
    const s = score(i);
    if (s > v) {
      at = i;
      v = s;
    }
  }
  return at;
}

// Quantiles suppress hot spots, cast shadows and small decoration.
function inspect(img) {
  const { w, h, d } = img, mask = alphaMask(img);
  const spans = rowSpans(mask, w, h);
  const width = y => spans.r[Math.round(y)] - spans.l[Math.round(y)];
  const at = (x, y) => (clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1)) * 4;
  function sample(x, y, rx, ry = rx, above = 0) {
    const a = [[], [], []], step = Math.max(1, Math.floor(Math.sqrt(rx * ry) / 35));
    for (let j = Math.max(0, Math.floor(y - ry), Math.ceil(above)); j <= Math.min(h - 1, y + ry); j += step)
      for (let i = Math.max(0, Math.floor(x - rx)); i <= Math.min(w - 1, x + rx); i += step) {
        const p = at(i, j);
        if (d[p + 3] > 127)
          for (let c = 0; c < 3; c++)
            a[c].push(d[p + c]);
      }
    const rgb = a.map(median);
    return { color: hex(rgb), grain: Math.round(clamp(quantile(a[1], .85) - quantile(a[1], .15), 0, 60)), n: a[0].length };
  }
  const edge = (i, j) => Math.min(100, Math.max(Math.abs(d[i] - d[j]), Math.abs(d[i + 1] - d[j + 1]), Math.abs(d[i + 2] - d[j + 2]), Math.abs(d[i + 3] - d[j + 3])));
  const row = (y, left = .08, right = .92) => {
    let v = 0;
    for (let x = w * left; x < w * right; x += 2)
      v += edge(at(x, y - 2), at(x, y + 1));
    return v / w;
  };
  return { w, h, width, data: d, mask, spans, at, sample, edge, row };
}

// Fit a regular set of wells to sustained transitions, independently on
// the two axes. Never sample powder through the occluding lid.
function wells(scan, r, base, seam, W, H, u, flags) {
  const { w, h, at, edge, sample, offset } = scan;
  const { cols, rows, shape } = r, disc = shape === 'disc';
  const closed = r.pose === 'closed';
  const round = disc && cols * rows === 1 && r.kind === 'compact';
  if (closed) {
    // Nothing on the artwork of a shut lid locates the wells.
    const dx = .88 * W / cols, dy = .84 * H / rows;
    const pw = disc ? .85 * Math.min(dx, dy) : .88 * dx, ph = disc ? pw : .88 * dy;
    return Array.from({ length: cols * rows }, (_, i) => [
      u((i % cols - (cols - 1) / 2) * dx), u(H / 2 + ((rows - 1) / 2 - Math.floor(i / cols)) * dy),
      u(pw), u(ph), u((disc ? .5 : .065) * Math.min(pw, ph)), '#ded8d0', 0
    ]);
  }
  const side = (w - W) / 2;
  const prior = Math.max(r.left * w, side + .022 * W);
  const fraction = disc ? .82 : .88;
  const colScore = Array.from({ length: w }, (_, x) => {
    let v = 0;
    for (let y = seam + 3; y < h * .975; y += 2)
      v += edge(at(x - 2, y), at(x + 1, y));
    return v / Math.max(1, h - seam);
  });
  let bestX = -Infinity, pw, dx;
  const pitch = (w - 2 * prior) / (cols - 1 + fraction);
  const l0 = Math.max(side + 3, prior - w * .042), l1 = Math.min(w * .47, prior + w * .042);
  for (let l = Math.ceil(l0); l <= l1; l++) {
    for (let f = cols === 1 ? 1 : .68; f <= 1.001; f += .01) {
      const p = (w - 2 * l) / (cols - 1 + f);
      if (cols > 1 && f > .977)
        continue;
      let v = 0;
      for (let i = 0; i < cols; i++) {
        const a = Math.round(l + i * p);
        v += colScore[a + offset] + colScore[w - a + offset];
      }
      v = v / cols - 75 * Math.abs(l - prior) / w - 14 * Math.abs(f - fraction);
      if (v > bestX) {
        bestX = v;
        pw = p * f;
        dx = p;
      }
    }
  }
  dx ??= pitch;
  pw ??= pitch * fraction;
  let bottom = r.bottom * h, dy = dx, ph = pw;
  const margin = H * .025;
  if (round) {
    ph = pw = Math.min(pw, W * .965, H * .965);
    bottom = base + H * .5 + pw * .5;
  }
  else {
    const available = bottom - Math.max(base, seam);
    const expected = rows === 1 ? available : Math.min(dx, (bottom - base - margin) / (rows - 1 + pw / dx));
    const score = Array.from({ length: h }, (_, y) => {
      let s = 0;
      for (let i = 0; i < cols; i++) {
        const x = .5 + offset / w + (i - (cols - 1) / 2) * dx / w;
        s += scan.row(y, x - pw * .27 / w, x + pw * .27 / w);
      }
      return s;
    });
    let bestY = -Infinity;
    for (let b = Math.round(bottom - .045 * h); b <= Math.min(bottom + .045 * h, h - margin); b++) {
      for (let p = Math.floor(expected * .74); p <= expected * 1.32; p++) {
        const height = rows === 1 ? p : disc ? pw : Math.min(p - 2, p * pw / dx);
        if (height <= 0 || rows > 1 && height > p - 1 || b - (rows - 1) * p - height < base + margin * .5 || b - (rows - 1) * p <= seam + 2)
          continue;
        let v = 0;
        for (let i = 0; i < rows; i++) {
          v += score[b - i * p] ?? 0;
          const t = Math.round(b - i * p - height);
          if (t > seam + 4)
            v += score[t] ?? 0;
        }
        v = v / rows - 30 * Math.abs(b / h - r.bottom) - 16 * Math.abs(p / expected - 1);
        if (v > bestY) {
          bestY = v;
          bottom = b;
          dy = p;
          ph = height;
        }
      }
    }
    if (rows === 1 && disc)
      ph = Math.min(pw, bottom - base - margin);
    if (bestY === -Infinity)
      flags.push('grid unclear');
  }
  if (disc && !round) {
    const samples = r.fine ? 48 : 24;
    const gap = r.fine ? 1 : 2;
    // Broad edge energy can peak on the outer rail. Test the full
    // circumference against transitions instead of trusting two tangents.
    const circles = Array.from({ length: samples }, (_, i) => [Math.cos(i * 2 * Math.PI / samples), Math.sin(i * 2 * Math.PI / samples)]);
    const energy = (x, y, radius) => {
      let sum = 0;
      for (const [a, b] of circles) {
        if (y + b * radius <= seam)
          continue;
        sum += edge(at(x + a * (radius - gap), y + b * (radius - gap)), at(x + a * (radius + gap), y + b * (radius + gap)));
      }
      return sum;
    };
    const rough = (w - 2 * prior) / (cols - .15);
    const rings = [];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const cx = w / 2 + offset + (i - (cols - 1) / 2) * rough, cy = h * r.bottom - rough * (rows - 1 - j + .42);
        let hit = 0, ring;
        for (let x = Math.round(cx - rough * .25); x <= cx + rough * .25; x += gap + 1)
          for (let y = Math.round(cy - rough * .3); y <= cy + rough * .3; y += gap + 1)
            for (let a = Math.floor(rough * .32); a < rough * .49; a += gap) {
              const score = energy(x, y, a);
              if (score > hit) {
                hit = score;
                ring = [x, y, a, i, j];
              }
            }
        if (ring)
          rings.push(ring);
      }
    const step = median(rings.filter(p => p[3] != (cols - 1) / 2).map(p => (p[0] - w / 2 - offset) / (p[3] - (cols - 1) / 2))) || rough;
    const diameter = median(rings.map(p => p[2])) * 2;
    const pitches = rings.flatMap(([, y, , i, j]) => rings.filter(q => q[3] === i && q[4] > j).map(q => (q[1] - y) / (q[4] - j)));
    const pitchY = median(pitches) || step;
    const foot = median(rings.map(p => p[1] + pitchY * (rows - 1 - p[4])));
    if (diameter > 0 && step > diameter) {
      dx = step;
      dy = Math.min(pitchY, (foot - base - diameter / 2 - 4) / Math.max(1, rows - 1));
      if (dy >= diameter)
        flags.splice(0, flags.length, ...flags.filter(v => v !== 'grid unclear'));
      pw = ph = Math.min(diameter, dy - 1);
      bottom = foot + diameter / 2;
    }
  }
  const pans = [];
  // A single row often continues behind a half-open lid. Estimate the
  // hidden extent from the opposite margin, sampling only the visible band.
  const extended = !r.upper && rows === 1 && !disc && cols > 1 && bottom - ph < seam + h * .067 && !['edge', 'inside'].includes(r.pose);
  const top = extended ? Math.min(bottom - ph, base + Math.max(.09 * H, h - bottom)) : null;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = (i - (cols - 1) / 2) * dx;
      // A lid may hide the upper rim of a well. Continue the adjacent
      // spacing underneath it instead of ending the well at that shadow.
      if (!r.upper && rows === 1 && !disc && bottom - ph < seam + 5)
        ph = Math.min(bottom - base - 4, Math.max(ph, pw));
      const y = bottom - (rows - 1 - j) * dy - ph / 2;
      const color = sample(w / 2 + offset + x, Math.max(y, seam + ph * .08), pw * (r.fine ? .33 : .27), Math.min(ph * (r.fine ? .33 : .28), Math.max(1, y + ph * .36 - seam)), seam + 2);
      if (!color.n)
        flags.push('pan hidden');
      const height = top === null ? ph : bottom - top;
      const center = top === null ? y : bottom - height * .5;
      // Separate high frequency glints from broad shading and pressed marks.
      const diffs = [];
      for (let v = Math.ceil(Math.max(seam + 4, y - .3 * ph)); v < y + .3 * ph; v += 2)
        for (let a = w / 2 + offset + x - .3 * pw; a < w / 2 + offset + x + .3 * pw; a += 2) {
          const p = at(a, v);
          diffs.push(Math.abs(scan.data[p + 1] - scan.data[at(a + 1, v + 1) + 1]));
        }
      const sparkle = clamp(Math.round(r.fine ? quantile(diffs, .79) * 1.54 : quantile(diffs, .82) * 1.62), 0, 60);
      pans.push([u(x), u(h - center), u(pw), u(height), u(Math.min(pw, ph) * (disc ? .5 : .066)), color.color, sparkle]);
    }
  return pans;
}

// Fine print sitting on the horizontal rails between pans.
function ink(scan, mask, to, budget) {
  const { w, h, lab: L, at, data } = scan;
  const flat = coarseMedian(L, mask, w, h, 6, 5);
  const delta = i => L[i * 3] - flat[i * 3];
  const cutoff = 8;
  const groups = [];
  for (const sign of [-1, 1]) {
    const field = Float32Array.from(mask, (v, i) => v ? clamp(.5 + (sign * delta(i) - cutoff) / 10, 0, 1) : 0);
    const conn = pieces(Uint8Array.from(field, v => Number(v > .5)), w, h);
    const ok = new Set(conn.list.filter(p => p.n >= 4 && p.x1 - p.x0 < w * .16 && p.y1 - p.y0 < h * .072 &&
      p.n < .004 * w * h && p.y1 - p.y0 >= 2 && p.x1 - p.x0 >= 1).map(p => p.id));
    const tones = [[], [], []];
    for (let i = 0; i < field.length; i++)
      if (ok.has(conn.id[i])) {
        if (field[i] > .69)
          for (let c = 0; c < 3; c++)
            tones[c].push(data[at(i % w, Math.floor(i / w)) + c]);
      }
      else
        field[i] = 0;
    if (tones[0].length < 8)
      continue;
    const loops = contours(field, w, h, 8);
    groups.push({ color: hex(tones.map(a => quantile(a, sign === 1 ? .84 : .16))), loops });
  }
  const art = [];
  for (const { loops, color } of groups.sort((a, b) => b.loops.length - a.loops.length)) {
    let path = '';
    for (const eps of [.28, .52, .78, 1]) {
      path = loops.map(l => linePath(l, eps, to)).join('');
      if (path.length <= budget)
        break;
    }
    if (path && path.length <= budget) {
      art.push({ on: 'body', kind: 'ink', path, color, confidence: .65 });
      budget -= path.length;
    }
  }
  return art;
}

// Type on a known face: segment the observed ink, then vectorise the
// boundaries at subpixel coverage. No strings or font substitution.
function inscription(scan, r, mask, to, faceEnd) {
  const { w, h, data: d } = scan;
  const [l, b, t, f] = r.box;
  const field = new Float32Array(w * h);
  const measure = i => {
    const j = i * 4;
    if (r.ink === 'foil')
      return d[j] - d[j + 2] + .65 * d[j + 1];
    return (d[j] + 2 * d[j + 1] + d[j + 2]) * .25 * (r.ink === 'dark' ? -1 : 1);
  };
  // The printed strokes occupy a small part of each row. A trimmed
  // substrate estimate preserves thin stems even on specular foil.
  const samples = [];
  for (let y = Math.floor(t * h); y < Math.min(faceEnd * .95, f * h); y++) {
    const row = [];
    for (let x = Math.round(l * w); x < b * w; x++) if (mask[y * w + x]) row.push(measure(y * w + x));
    const paper = median(row);
    for (let x = Math.round(l * w); x < b * w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const value = measure(i) - paper;
      field[i] = Math.max(value, 0);
      samples.push(field[i]);
    }
  }
  const peak = quantile(samples, .986);
  if (peak < 7) return [];
  const threshold = Math.max(3, peak * (r.ink === 'foil' ? .32 : r.ink === 'dark' ? .31 : .41));
  const raw = field.slice();
  for (let i = w; i < field.length - w; i++) if (mask[i])
    field[i] = raw[i] * .56 + .16 * (raw[i - 1] + raw[i + 1]) + .06 * (raw[i - w] + raw[i + w]);
  const segments = pieces(Uint8Array.from(field, v => Number(v > threshold)), w, h);
  const kept = new Set(segments.list.filter(p => p.n >= 9 && p.y1 - p.y0 >= 2 && p.x1 - p.x0 < .94 * w
    && p.x1 - p.x0 < 12 * (p.y1 - p.y0 + 1)).map(p => p.id));
  const tones = [[], [], []];
  for (let i = 0; i < field.length; i++) {
    if (!kept.has(segments.id[i])) {
      field[i] = Math.min(.48, .5 + (field[i] - threshold) / peak);
      continue;
    }
    if (field[i] > peak * .64)
      for (let c = 0; c < 3; c++)
        tones[c].push(d[4 * i + c]);
    field[i] = clamp(.5 + (field[i] - threshold) / peak, 0, 1);
  }
  if (tones[0].length < 12)
    return [];
  const color = hex(tones.map(a => quantile(a, r.ink === 'dark' ? .13 : r.ink === 'foil' ? .24 : .84)));
  const loops = contours(field, w, h, 6);
  for (const eps of [.17, .25, .38, .55, .78]) {
    const path = loops.map(l => linePath(l, eps, to)).join('');
    if (path && path.length <= 6700)
      return [{ on: 'cap', kind: 'ink', color, path, confidence: .72 }];
  }
  return [];
}

// Find narrow, coherent valleys with two opposing shoulders. Contour
// the response inside each pan. Discard small flecks and the pan wall.
function pressLines(scan, pans, seam, u, budget) {
  const { w, h, data, at, offset } = scan;
  const luma = new Float32Array(w * h);
  for (let i = 0; i < luma.length; i++) luma[i] = (data[4 * i] + 2 * data[4 * i + 1] + data[4 * i + 2]) / 4;
  const soft = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) soft[i] += luma[i + j * w + k] / 25;
  }
  const cx = w / 2 + offset;
  return pans.map(([px, py, pw, ph, r]) => {
    const field = new Float32Array(w * h);
    const scale = Math.max(4, Math.round(w * .009));
    for (let y = seam + 5; y < h - 4; y++) for (let x = 5; x < w - 4; x++) {
      const dx = Math.abs(u(x - cx) - px) - pw / 2 + r, dy = Math.abs(u(h - y) - py) - ph / 2 + r;
      if (Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(0, Math.max(dx, dy)) > r - u(5)) continue;
      const i = at(x, y) / 4;
      let contrast = 0;
      for (const step of [scale, scale * w, Math.round(.7 * scale) * (w + 1), Math.round(.7 * scale) * (w - 1)]) {
        const a = soft[i + step] - soft[i], b = soft[i - step] - soft[i];
        contrast = Math.max(contrast, Math.min(a, b) * .65 + (a + b) * .175);
      }
      field[i] = clamp(contrast / 10, 0, 1);
    }
    const loops = contours(field, w, h, 30).sort((a, b) => b.length - a.length);
    const to = ([x, y]) => [u(x - cx), u(h - y)];
    let path = '';
    for (const loop of loops) {
      const line = linePath(loop, 1.45, to);
      if (path.length + line.length < budget / pans.length) path += line;
    }
    return path;
  });
}

function trayOf(img, scan, r, item, u) {
  const { w, h, row, width, sample, mask } = scan;
  const { pose, shape } = r;
  const round = shape === 'disc' && r.kind === 'compact';
  const closed = pose === 'closed', inner = pose === 'inside' || pose === 'edge';
  const line = r.seam * h;
  let seam = closed ? 0 : best(Math.max(3, line - h * .054), line + h * .054, y => row(y) + Math.abs(width(y - 1) - width(y + 1)) / w * 95 - 42 * Math.abs(y - line) / h);
  // A straight lip that casts a shadow onto the tray often has a
  // stronger horizontal highlight above it. Follow both side steps.
  if (!closed && !inner && !round) {
    const step = best(line - h * .062, line + h * .062, y => width(y - 2) - width(y + 2) + row(y) * .4);
    if (width(step - 2) - width(step + 2) > .035 * w)
      seam = step;
  }
  const offset = scan.offset = round ? 0 : Math.round(clamp(median(Array.from({ length: 50 }, (_, j) => {
    const y = Math.floor(seam + (h - seam) * (.2 + .012 * j));
    return (scan.spans.l[y] + scan.spans.r[y] - w) / 2;
  })), -w * .012, w * .012));
  const widths = Array.from({ length: h }, (_, y) => width(y));
  const W = quantile(widths.slice(Math.floor(seam + (h - seam) * .15)), .87);
  const nominal = Math.min(w, h) * .066;
  let thick = closed ? nominal : clamp(seam - best(seam - nominal * 1.7, seam - nominal * .42, y => row(y) - .04 * Math.abs(seam - nominal - y)), 3, seam * .65);
  if (shape === 'disc' && r.cols > 2 && !inner)
    thick = Math.min(thick, h * .018);
  if (inner)
    thick = Math.min(nominal * (pose === 'edge' ? 1.16 : .68), seam * .65);
  const joint = Math.min(.006 * w / (r.kind === "compact" ? .79 : 1.23), h * .014, thick * .27);
  const base = closed ? joint : inner ? seam + joint : round ? Math.max(joint + 3, h - W) : thick + joint * (1 - line / h);
  const H = h - base;
  if (round && !inner)
    thick = clamp(base - joint * (1 - line / h), 3, seam * .6);
  const R = round ? Math.min(W, H) / 2 : best(.01 * H, .49 * Math.min(H, W), radius => {
    let err = 0;
    for (let i = 1; i <= H * .45; i += 2) {
      const ideal = i < radius ? W - 2 * (radius - Math.sqrt(i * (2 * radius - i))) : W;
      err += Math.min(w * .07, Math.abs(width(h - i) - ideal));
    }
    return -err;
  });
  let pans = wells(scan, r, base, r.upper ? h * r.upper.bottom : seam, W, H, u, item.flags);
  if (r.upper) {
    const { groups, left, bottom } = r.upper;
    const upper = wells(scan, { ...r, cols: groups.length, left, bottom, upper: undefined }, base, seam, W, H, u, item.flags);
    const row = [];
    for (const [j, [x, y, pw, ph, pr]] of upper.entries()) {
      const count = groups[j], width = Math.floor(pw / count) - 2;
      for (let i = 0; i < count; i++) {
        const a = Math.round(x + pw * ((i + .5) / count - .5));
        const color = sample(w / 2 + offset + a * h / 4000, (seam + bottom * h) / 2, width * h / 12000, (bottom * h - seam) * .28, seam + 2);
        row.push([a, y, width, ph, Math.min(12, pr), color.color, color.grain]);
      }
    }
    pans = [...row, ...pans];
  }
  // Adjacent pressed shades can share one metal frame.
  if (r.pressed && pans.length > 1) {
    const dx = pans[1][0] - pans[0][0], dy = pans[0][1] - pans[r.cols][1];
    for (const pan of pans) {
      pan[2] = dx - 2; pan[3] = dy - 2; pan[4] = 10;
    }
  }
  const latch = pose === 'edge' && shape === 'disc' && W > H && r.rows >= 2;
  const margin = (W / 2 - (Math.abs(pans[0][0]) + pans[0][2] / 2) * h / 4000);
  const left = (w - W) / 2 + offset;
  let shell = sample(left + margin * .26, h - H * .43, Math.max(1, margin * .15), H * .135).color;
  let deck = sample(left + margin * .78, h - H * .43, Math.max(1, margin * .13), H * .155).color;
  if (!round && margin > 6 && r.cols > 1 && !inner && !closed) {
    // Sample the exposed outer rail separately from the inner tray.
    // The side rail can be just one or two millimeters wide.
    const a = sample(left + margin * .11, h - H * .45, Math.max(1, .063 * margin), H * .27);
    if (a.n) shell = a.color;
  }
  if (pose === 'edge' && r.cols > 1) {
    const mid = w / 2 + offset + (pans[0][0] + pans[1][0]) * h / 8000;
    deck = sample(mid, h - pans.at(-1)[1] * h / 4000, 2, H * .12).color;
  }
  const faceEnd = Math.max(1, seam - thick);
  const face = inner ? shell : sample(w * .5, closed ? h * .5 : faceEnd * .5, w * .37, closed ? h * .39 : faceEnd * .38).color;
  // Reject a narrow vertical reflection as the injection-moulded surround.
  if (parseInt(shell.slice(3, 5), 16) < 12 && parseInt(deck.slice(3, 5), 16) > 65) deck = shell;
  const edge = sample(w * .5, seam - thick * .45, w * .4, thick * .23).color;
  const lidW = closed ? W : Math.max(W, Math.min(W * 1.14, quantile(widths.slice(0, seam), .97)));
  const lidH = H;
  // Back-project the visible face between the hinge and the front lip.
  // The lip contributes depth * sin(angle) to the total height.
  const cosine = clamp((faceEnd - joint) / (lidH + joint), 0, .985);
  const angle = closed ? 0 : Math.acos(inner ? -cosine : cosine);
  const depth = closed ? nominal : thick / Math.sin(angle);
  if (depth > H * .28)
    item.flags.push('lid depth uncertain');
  const taper = round || inner || closed ? 0 : clamp((lidW - width(faceEnd * .15)) / 1.7, 0, .05 * lidW);
  const lid = { offset: u(-offset), w: u(lidW), h: u(lidH), r: u(round ? Math.min(lidW, lidH) / 2 : R), taper: u(taper), depth: guess(u(depth)), angle: +angle.toFixed(5), stop: +Math.max(2.16, angle + .14).toFixed(5), face, edge: round && !inner ? face : edge, lettering: "plain" };
  if (r.legible && !inner && !closed && faceEnd >= 15) {
    const inset = round ? .19 : .032;
    const lightInk = Array.from(mask.keys()).some(i => i < w * faceEnd * .7 && i % w > w * .18 && i % w < w * .82 && scan.data[4 * i + 1] > 180 && scan.data[4 * i + 3] > 200) && parseInt(face.slice(3, 5), 16) < 74;
    const read = mask.map((a, i) => {
      const y = Math.floor(i / w) / faceEnd, x = i % w / w;
      if (lightInk)
        return a && y > .012 && y < .945 && x > (w - width(y * faceEnd)) * .5 / w + .008 && x < 1 - (w - width(y * faceEnd)) * .5 / w - .008 ? 1 : 0;
      return a && y > .035 && y < .94 && x > inset && x < 1 - inset && (!round || Math.hypot(x - .5, y - .5) < .43) ? 1 : 0;
    });
    // Inverse of the projected trapezoid. The far edge has a smaller
    // scale, and the vanishing point also changes the row spacing.
    const ratio = (lidW - 2 * taper) / lidW;
    const to = ([x, y]) => {
      const v = y / faceEnd;
      const scale = ratio + (1 - ratio) * v;
      return [u((x - w / 2) * Math.sqrt(ratio) / scale), u(-lidH * v / scale)];
    };
    if (r.ink)
      item.art = inscription(scan, r, read, to, faceEnd);
    if (item.art.length) lid.lettering = 'traced';
  }
  item.omissions.push(lid.lettering === 'plain' ? 'plain lid, exterior print unresolved or unseen' : 'only clear lid marks retained');
  if (r.skip) item.guesses.push('empty applicator recess dimensions');
  if (latch) item.guesses.push('catch dimensions');
  if (!closed) item.omissions.push('unresolved small tray details and shade text');
  // A rounded outside corner must also clear the outermost pan.
  const clearance = Math.min(...pans.map(([x, y, pw, ph, pr]) => u(R) - pr - Math.hypot(Math.max(0, Math.abs(x) + (pw / 2 - pr) - (u(W) / 2 - u(R))), Math.max(0, Math.abs(y - u(H) / 2) + (ph / 2 - pr) - (u(H) / 2 - u(R))))));
  const edgeGap = Math.min(...pans.map(([x, y, pw, ph]) => Math.min(u(W) / 2 - Math.abs(x) - pw / 2, y - ph / 2, u(H) - y - ph / 2)));
  if (pans.some(([x, y, pw, ph], i) => pans.slice(i + 1).some(([a, b, c, d]) => Math.abs(x - a) < (pw + c) / 2 && Math.abs(y - b) < (ph + d) / 2)))
    item.flags.push('overlapping wells');
  if (edgeGap < 4 || clearance < 3 && u(R) > Math.min(pans[0][2], pans[0][3]) * .5)
    item.flags.push('pan outside tray');
  const insetUnits = Math.round(Math.max(0, Math.min(u(margin * (latch ? .28 : .54)), edgeGap - 6, clearance > 0 ? clearance - 6 : Infinity)));
  if (latch) {
    // Low relief near the catch is visible as paired bright and dark
    // edges. Trace the embossed outline in the empty strip under the pans.
    const foot = Math.min(...pans.map(p => p[1] - p[3] * .5));
    const top = foot * h / 4000;
    const field = new Float32Array(w * h);
    const gray = i => scan.data[i * 4 + 1];
    for (let y = Math.ceil(h - top + 1); y < h - Math.max(insetUnits * h / 4000 + 2, .054 * h); y++)
      for (let x = Math.floor(w * .37); x < w * .63; x++) {
        const i = y * w + x;
        const base = median([-5, 5, -4 * w, 4 * w, 4 * w - 4, 4 * w + 4, -4 * w - 4, -4 * w + 4].map(q => gray(i + q)));
        const c = Math.abs(gray(i) - base);
        field[i] = clamp(c / 13, 0, 1);
      }
    const path = contours(field, w, h, 12).map(p => linePath(p, .48, ([x, y]) => [u(x - w / 2 - offset), u(h - y)])).join('');
    if (path && path.length < 4800) item.art.push({ on: 'body', kind: 'ink', path, color: hex([0, 1, 2].map(c => quantile(Array.from(field.keys()).filter(i => field[i] > .65).map(i => scan.data[i * 4 + c]), .91))), confidence: .6 });
  }
  if (!r.turn && !r.upper && !closed && !round && !r.pressed && !inner && r.shape !== "disc" && r.cols >= 5) {
    const read = mask.map((a, i) => {
      const y = h - Math.floor(i / w), x = i % w - w / 2 - offset;
      if (u(y) < insetUnits + u(2) || y < .035 * h || y > h - seam - 4 || Math.abs(x) > W * .43)
        return 0;
      if (shape === 'disc' && pose === 'edge' && (y > pans.at(-1)[1] * h / 4000 - pans.at(-1)[3] * h / 8000 - 1 || y < .043 * h || Math.abs(x) > .14 * W))
        return 0;
      if (r.rows > 1 && shape === 'rect' && y < pans.at(-1)[1] * h / 4000 - pans.at(-1)[3] * h / 8000 - h * .042)
        return 0;
      if (r.rows === 1 && y > pans[0][1] * h / 4000 - pans[0][3] * h / 8000 - 1)
        return 0;
      return a && !pans.some(([px, py, pw, ph, pr]) => Math.hypot(Math.max(0, Math.abs(u(x) - px) - pw / 2 + pr), Math.max(0, Math.abs(u(y) - py) - ph / 2 + pr)) <= pr + u(2)) ? 1 : 0;
    });
    const to = ([x, y]) => [u(x - w / 2 - offset), u(h - y)];
    item.art.push(...ink(scan, read, to, 10800 - item.art.reduce((s, a) => s + a.path.length, 0)));
  }
  // Circular compacts have concentric bands around the well. Sample
  // several rays near the foot so a single glint cannot colour a ring.
  let rings;
  if (round && !closed && Math.abs(W - H) < W * .015 && margin > 9 && insetUnits > 0) {
    const split = insetUnits * h / 4000;
    const band = (start, end) => Array.from({ length: 7 }, (_, i) => {
      const radius = W / 2 - start - (end - start) * (i + .5) / 7;
      const tones = Array.from({ length: 19 }, (_, j) => {
        const theta = (j - 9) * .057;
        const idx = scan.at(w / 2 + radius * Math.sin(theta), h - H / 2 + radius * Math.cos(theta));
        return scan.data.subarray(idx, idx + 3);
      });
      return hex([0, 1, 2].map(c => median(tones.map(v => v[c]))));
    });
    rings = [band(0, split), band(split, margin)];
  }
  if (r.skip) {
    const foot = Math.min(...pans.map(p => p[1] - p[3] / 2));
    const usable = foot - insetUnits - u(.05 * h);
    if (usable > u(.06 * h)) item.slot = [Math.round(insetUnits + usable / 2 + u(.015 * h)), u(W * .76), Math.round(usable * .87)];
  }
  const relief = r.pressed ? pressLines(scan, pans, seam, u, Math.max(3300, 10900 - item.art.reduce((n, a) => n + a.path.length, 0))) : undefined;
  if (relief) item.guesses.push('pressed line depth');
  return { w: u(W), h: u(H), r: u(R), latch, relief, rings, depth: guess(u(Math.min(W, H) * .125)), shell, deck, inset: insetUnits, pans, lid };
}

function jarOf(scan, u) {
  const { w, h, width, row, sample } = scan;
  const seam = best(h * .28, h * .68, y => row(y));
  const profile = [];
  for (let y = 0; y < h; y += Math.max(1, Math.round(h / 42)))
    profile.push([u(h - y), u(width(y) / 2)]);
  profile.push([0, u(width(h - 1) / 2)]);
  const bands = (a, b) => [.135, .5, .865].map(x => {
    const colors = Array.from({ length: b - a }, (_, j) => {
      const swatch = sample(w * x, j + a, w * .073, .5);
      return swatch.n ? labOfHex(swatch.color) : null;
    });
    return stopsOf(colors, 20).map(([t, c]) => [t, hexOf(c)]);
  });
  const facetAt = (a, b) => best(.17 * w, .35 * w, x => {
    let score = 0;
    for (let y = seam * a; y < seam * b; y++)
      for (const side of [-1, 1]) {
        const u = w * .5 + side * x;
        score += scan.edge(scan.at(u - 1, y), scan.at(u + 1, y));
      }
    return score;
  });
  const facet = [facetAt(.1, .35), facetAt(.35, .7), facetAt(.7, .96)].map(x => x / w);
  // Facet boundaries are straight, apart from the rolled shoulder.
  const center = median(facet);
  facet[0] = +Math.min(center, facet[0]).toFixed(4);
  facet[2] = +Math.max(center, facet[2]).toFixed(4);
  facet[1] = +((facet[0] + facet[2]) / 2).toFixed(4);
  return { facet, glass: bands(seam, h), seam: u(h - seam), shell: sample(.5 * w, (h + seam) / 2, w * .32, h * .14).color, cap: sample(w * .5, seam * .56, w * .4, seam * .34).color, product: '#ded8d0', sides: 8, profile };
}

export function fitCase(photo, product, reading) {
  const { id, title, facts, heightCm } = product;
  const view = { box: bbox(alphaMask(photo), photo.w, photo.h), keep: [0, photo.w], turn: 0 };
  if (reading.turn) {
    view.turn = reading.turn;
    const [left, top, right, bottom] = view.box;
    const cx = photo.w / 2, cy = photo.h / 2, dir = Math.sign(reading.turn);
    const x = [top, bottom].map(y => Math.round(cx + dir * (y - cy))).sort((a, b) => a - b);
    const y = [left, right].map(x => Math.round(cy - dir * (x - cx))).sort((a, b) => a - b);
    view.box = [x[0], y[0], x[1], y[1]];
  }
  const img = apply(photo, view), scan = inspect(img);
  const u = n => Math.round(4000 * n / img.h);
  const { kind, pose } = reading;
  const item = {
    v: 1, id, category: 'makeup', kind, title, brand: facts.Brand, heightCm, view, width: u(img.w), symmetry: +mirrorLine(scan.spans).score.toFixed(4), split: { confidence: .8 }, flags: [], art: [], omissions: reading.skip ? [reading.skip] : [],
    guesses: ['scale', 'depth', 'back and hidden faces', 'material, finish, grain and trim', 'motion weight and damping']
  };
  if (pose === 'photo') {
    item.flags.push('ambiguous view or packaging');
    item.split.confidence = 0;
    return item;
  }
  if (kind === 'jar') {
    item.guesses.push('thread pitch, neck and interior', 'fill and color', 'facet bevels, gasket and glass refraction', 'lid clearance, travel and resting position');
    item.omissions.push('plain lid, top unseen');
    item.jar = jarOf(scan, u);
  }
  else {
    scan.lab = labPlane(img);
    item.guesses.push('hinge, opening angle, travel and stop', 'mirror, reflection and unseen interior', 'lid taper and overhang', 'pan depth and occluded edges');
    if (pose === 'closed')
      item.guesses.push('plain pans, count and layout');
    item.tray = trayOf(img, scan, reading, item, u);
  }
  item.flags = [...new Set(item.flags)];
  return item;
}
