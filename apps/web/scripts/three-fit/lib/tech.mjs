import { wrist } from '../tech/wrist.mjs';
import { traceFrame } from '../tech/eyewear.mjs';
import { display } from '../tech/display.mjs';
import { specs } from '../tech/specs.mjs';
export { foreground } from '../tech/crop.mjs';
import { alphaMask, bbox, labPlane, pieces, median } from './image.mjs';
import { apply, mirrorLine, rowSpans } from './view.mjs';
import { contours, linePath } from './trace.mjs';
import { fillOf } from './perfume.mjs';

const categories = [
  ['phone', /iphone/i], ['tablet', /ipad/i], ['laptop', /macbook/i], ['desktop', /mac mini|mac studio|imac/i],
  ['watch', /watch|fitbit/i], ['glasses', /glasses|vision pro/i], ['headphones', /headphones|airpods max/i],
  ['earbuds', /earbuds|airpods/i], ['speaker', /speaker|homepod|echo/i], ['camera', /camera|indoor cam|doorbell/i],
  ['controller', /controller|switch lite|remote player/i], ['input', /mouse|keyboard|trackpad|stream deck|fire tv stick/i],
];
export const classify = title => categories.find(([, re]) => re.test(title))?.[0] ?? 'other';
const round = x => Math.round(x * 10000) / 10000;

function print(img, predicate, color, min = 12, tolerance = 0.85) {
  const { w, h, d } = img;
  const field = Float32Array.from(alphaMask(img), (on, i) => on ? predicate(d[4 * i], d[4 * i + 1], d[4 * i + 2], (i % w) / w, Math.floor(i / w) / h) : 0);
  const loops = contours(field, w, h, min);
  const to = ([x, y]) => [(x + 0.5 - w / 2) * 4000 / h, (h - y - 0.5) * 4000 / h];
  const path = loops.map(loop => linePath(loop, tolerance, to)).join('');
  return { on: 'body', kind: 'ink', path, color, confidence: 0.85 };
}

// Radius samples along a turned housing. Suppress loose edge fibres with a short median.
function radial({ l, r }, h) {
  const radius = Array.from(l, (x, i) => Math.max(0, (r[i] - x) / 2 / h));
  const step = Math.ceil(h / 80);
  const out = [];
  for (let y = 0; y < h - step / 2; y += step) {
    out.push([round(median(radius.slice(y, Math.min(h, y + step)))), round(1 - (y + step / 2) / h)]);
  }
  out.push([round(radius.at(-1)), 0]);
  out[0][1] = 1;
  return out.reverse();
}

export function fitTech({ id, title }, original) {
  const kind = classify(title);
  const view = { keep: [0, original.w], turn: 0, box: bbox(alphaMask(original), original.w, original.h) };
  const img = apply(original, view);
  const { w, h } = img;
  const mask = alphaMask(img);
  const spans = rowSpans(mask, w, h);
  const width = round(w / h);
  const symmetry = round(mirrorLine(spans).score);
  const spec = specs[id];
  const base = { v: 1, spec, selection: original.selection, category: 'tech', id, title, kind, view, width, symmetry, flags: [], split: { confidence: 0 } };
  const photo = reason => ({ ...base, photo: reason });

  // Only recognized layouts reach this point. Confidence is a heuristic,
  // separate from the measured silhouette and from the score of the render.
  const fit = (model, depth, guesses, extra = {}) => ({
    ...base, model, camera: calibration(model, width, spec, original.screenRatio), split: { confidence: 0.85 }, depth: { value: round(depth), confidence: 0.45, by: 'script' },
    guesses: [spec ? 'presentation scale' : 'scale and depth', 'back', 'materials', 'hidden interiors', 'camera', ...guesses], ...extra,
  });
  const fill = (use = mask) => fillOf(labPlane(img), use, spans, w, 0, h, 14, 9);
  if (spec && /doorbell/i.test(title) && original.selection) {
    const art = [print(img, (r, g, b, x, y) => y > .899 && y < .966 && x > .36 && x < .8 && g > 64, '#606163', 9, .67)];
    return fit('doorbell', spec.mm[2] / spec.mm[1], ['rim radius', 'optics', 'button stroke', 'microphone', 'lens reflection', 'rear plate and fasteners'], { art, camera: { angles: [-.009, .201, 0], limits: [.008, .014, .006], from: 'control centre, face width and lens ellipse' } });
  }
  if (spec && /power bank/i.test(title)) {
    return fit('bank', spec.mm[2] / spec.mm[1], ['connector', 'power display', 'lead and clip', 'switch'], { camera: { angles: [.24, -.46, -.36], limits: [.29, .31, .18], from: 'long edges, power button ellipse' } });
  }
  if (original.selection && spec && kind !== 'watch') {
    const [W, H, D] = spec.mm;
    if (kind === 'phone') {
      const dark = img.d[4 * (Math.floor(h * .4) * w + Math.floor(w * .6)) + 1] < 100;
      const logo = print(img, (r, g, b, x, y) => x > .33 && x < .78 && y > .425 && y < .59 && g < (dark ? 32 : 218), dark ? '#121215' : '#dac9e0', 8, .46);
      return fit('slab', D / H, ['lens stack', 'button positions', 'logo depth', 'front glass', 'port', 'finish'], { width: round(W / H), dark, art: [logo] });
    }
    const mini = kind === 'tablet' && W < 150;
    const screen = display(img, kind === 'laptop', mini);
    if (!screen.art.length) return photo('display too complex');
    if (kind === 'tablet') return fit('slab', D / H, ['display gradient', 'lens', 'controls', 'port', 'bezel', 'repaired alpha', 'camera ring', 'rear badge position'], { repair: original.repair, variant: mini ? 'mini' : 'air', width: round(W / H), ...screen });
    return fit('notebook', D / W, ['display gradient', 'hinge angle', 'keyboard layout without legends', 'deck recess', 'feet', 'smaller size', 'screen corners'], { width: round(W / D), ...screen });
  }
  if (kind === 'watch' && spec) {
    if (/ultra/i.test(title) && !original.selection) return photo('could not separate straps');
    const variant = /ultra/i.test(title) ? 'ultra' : /fitbit air/i.test(title) ? 'woven' : /edge/i.test(title) ? 'wide' : 'narrow';
    return fit('band', .83, ['strap length and thickness', 'buckle', 'flex', 'display rectification and colours', 'sensor seating', 'perspective of case', 'woven repeat', 'strap holes and screen lettering', 'hidden part of loop', 'fasteners', 'side controls'], wrist(img, variant));
  }
  if (kind === 'glasses' && !/vision/i.test(title)) {
    const variant = /adventurer/i.test(title) ? 'amber' : /gen 2/i.test(title) ? 'blue' : 'clear';
    return fit('frames', 3, ['fit size', 'rim curvature', 'tint', 'hinge offsets', 'temple shape', 'fold stops', 'logo omitted', 'nose pads', 'mirrored far rim', 'deprojection of photographed lens and rim', ...(!spec ? ['lens and temple dimensions'] : [])], { variant, trace: traceFrame(img, variant), camera: { angles: [.239, -.724, -.062], limits: [.086, .12, .09], distance: 6.3, horizon: .45, from: 'hinge spacing and projected temple slope' } });
  }
  if (kind === 'headphones') {
    const variant = /max/i.test(title) ? 'max' : /bose/i.test(title) ? 'green' : /530/i.test(title) ? 'on-ear' : 'over-ear';
    const side = variant === 'max';
    const yaw = side ? Math.PI / 2 : variant === 'green' ? 1.01 : -1.03;
    return fit('phones', spec ? spec.mm[2] / spec.mm[1] : .41, ['retracted size convention', 'cup section', 'padding', 'swivel stop', 'band flex', 'slider extension', ...(side ? [] : ['ear angle', 'retracted hinge', 'yoke', 'control positions', 'pad texture', 'unresolved lettering and folding stops']), ...(!spec ? ['dimensions'] : [])], { variant: /beats/i.test(title) ? 'beats' : variant, camera: { angles: side ? [0, yaw, 0] : [-.24, yaw, variant === 'green' ? .29 : -.26], limits: side ? [.04, .03, 0] : [.28, .41, .44], from: 'cup ellipse, projected band axis and separation' } });
  }
  if (/trackpad/i.test(title) && spec) {
    return fit('trackpad', 1, ['foot position', 'bevels', 'wedge', 'power switch', 'socket'], { width: round(spec.mm[0] / spec.mm[2]), camera: { angles: [.16, -.739, .024], limits: [.06, .16, .038], distance: 16, horizon: .35, from: 'four corners, front edge slope and wedge height' } });
  }
  if (/magic mouse/i.test(title) && spec) {
    return fit('shellMouse', 1, ['shell arch', 'lip contour', 'feet', 'sensor and power switch', 'click travel', 'badge placement'], { width: round(spec.mm[0] / spec.mm[2]), camera: { angles: [.171, -1.088, .023], limits: [.062, .14, .022], from: 'shoe baseline and shell arc' } });
  }
  if (/beats pill/i.test(title) && spec) {
    return fit('pill', spec.mm[2] / spec.mm[1], ['end radii', 'grille pitch and boundary', 'buttons', 'socket', 'lanyard anchor without removable strap', 'badge relief', 'foot'], { width: spec.mm[0] / spec.mm[1], camera: { angles: [.085, .648, -.091], limits: [.072, .16, .055], distance: 7.5, horizon: .48, from: 'end circles and convergence of long edges' } });
  }
  if (spec && /blink mini|lg indoor/i.test(title)) {
    const tube = /lg/i.test(title);
    const [W, H, D] = spec.mm;
    return fit('standCamera', tube ? D / H : .593 * D / W, ['mount', 'cable', 'lens stack', 'pivot offset', 'tilt stop', 'head height', 'base and barrel proportions from maker diagram', 'rear cover', 'side printing omitted'], {
      art: tube ? [] : [print(img, (r, g, b, x, y) => x > .228 && x < .438 && y > .482 && y < .543 && g > 67, '#515153', 6, .48)],
      variant: tube ? 'barrel' : 'cube', camera: { angles: tube ? [.277, -.677, 0] : [.042, -.479, 0], limits: [.16, .31, .055], from: 'base ellipse, face and housing edges' }
    });
  }
  if (spec && /go party/i.test(title)) {
    return fit('party', spec.mm[2] / spec.mm[1], ['grille weave', 'dial travel', 'strap', 'emitter hues', 'end caps'], {
      camera: { angles: [.32, .15, 0], limits: [.19, .4, .05], from: 'top ellipse and hem' }
    });
  }
  if (/airpods pro/i.test(title)) return photo('one earbud suspended, case and lids occluded');
  if (/airtag/i.test(title)) return photo('lower rim missing from alpha');
  if (/roku|stick HD|switch lite/i.test(title)) return photo('retail package or overlapping hardware');
  if (/vision pro|imac/i.test(title)) return photo('occluded assembly or multiple overlapping views');
  if (/jlab/i.test(title) && kind === 'earbuds') return photo('loose earbuds and obscured wells');
  if (symmetry < 0.95) return photo('no reliable geometry for this camera angle');
  if ((kind === 'laptop' || /keyboard/i.test(title)) && width > 1.45) {
    const keys = keyboard(img, mask);
    if (keys) return fit('keyboard', kind === 'laptop' ? 0.987 : 0.092, ['key travel', 'key wells', 'underside', ...(kind === 'laptop' ? ['screen off', 'hinge stop', 'deck perspective'] : [])], keys);
  }
  if (/pedal/i.test(title) && width > 2) {
    const art = [print(img, (r, g, b, x, y) => x > 0.37 && x < 0.647 && y > 0.2 && y < 0.56 && g < 34, '#101011', 13, 0.83),
    print(img, (r, g, b, x, y) => x > 0.37 && x < 0.647 && y > 0.2 && y < 0.56 && g > 124, '#dededf', 13, 0.82)];
    return fit('pedal', 1.35, ['deck pitch', 'pedal travel', 'rear pivots', 'feet', 'taper'], { art });
  }
  if (/mouse/i.test(title) && width < 0.65) {
    const art = [print(img, (r, g, b, x, y) => b - r > 38 && b > 130 && y > 0.4, '#7ec1fb', 14, 0.57)];
    return fit('mouse', 0.31, ['arched shell', 'button travel', 'scroll detents', 'skates', 'sensor'], { art, profile: radial(spans, h) });
  }
  if (/stream deck/i.test(title) && width > 1.3 && width < 1.65) {
    const art = [print(img, (r, g, b, x, y) => y < 0.15 && g > 110, '#eaeaec', 8, 0.62)];
    // The LCD windows share the same outline; trace the dominant hue of
    // each icon and its contrasting light and dark marks separately.
    const colors = ['#075087', '#008bdc', '#48bcaf', '#dade62', '#cf4d91', '#cc67cf', '#c96449', '#151c45'];
    const color = (r, g, b) => {
      if (Math.max(r, g, b) - Math.min(r, g, b) < 45) return -1;
      if (r > g && r > b) return b > g ? 4 : 6;
      if (r > 140 && b > 190) return 5;
      if (g > b) return b > 120 ? 2 : 3;
      return b > 165 ? 1 : b > 94 ? 0 : 7;
    };
    for (const [i, c] of colors.entries()) art.push(print(img, (r, g, b, x, y) => y > 0.19 && color(r, g, b) === i, c, 46, 1.24));
    art.push(print(img, (r, g, b, x, y) => y > 0.2 && r > 142 && g > 142 && b > 145, '#f4f5fc', 10, 0.77));
    return fit('deck', 0.17, ['key travel', 'display recesses', 'stand'], { art });
  }
  if (/transmitter/i.test(title) && width < 0.35) {
    const art = [print(img, (r, g, b, x, y) => y > 0.781 && y < 0.91 && x > 0.2 && x < 0.8 && g < 209, '#aaadaf', 9, 0.5)];
    const split = Array.from(spans.l).findIndex((x, y) => spans.r[y] - x > w * 0.43);
    return fit('transmitter', 0.077, ['plug rings', 'lead stiffness', 'switch travel', 'charging socket'], { seam: round(1 - (split - 4) / h), art });
  }
  if (/fire tv stick/i.test(title) && width < 0.35) {
    const art = [print(img, (r, g, b, x, y) => x > 0.08 && x < 0.92 && y > 0.02 && y < 0.7 && g > 132 && r > 130, '#f6f6f6', 6, 0.55),
    print(img, (r, g, b, x, y) => x > 0.12 && x < 0.46 && y > 0.728 && y < 0.759 && r > 118, '#f7f9fd', 5, 0.47),
    print(img, (r, g, b, x, y) => x > 0.55 && x < 0.86 && y > 0.729 && y < 0.754 && g < 121 && r > 80, '#aa1b1b', 5, 0.45),
    print(img, (r, g, b, x, y) => x > 0.2 && x < 0.79 && y > 0.856 && y < 0.95 && g > (x > 0.54 ? 60 : 71), '#bdbec1', 7, 0.38),
    print(img, (r, g, b, x, y) => x > 0.2 && x < 0.79 && y > 0.856 && y < 0.95 && g < 26, '#050506', 7, 0.41)];
    const housing = fill();
    housing.down = [[0, '#646466'], [125, '#48494b'], [550, '#373739'], [850, '#28292a'], [1000, '#101113']];
    delete housing.levels;
    housing.across = Array.from({ length: 9 }, (_, i) => [[13, 9, 2, 0, -2, -2, -1, 0, 1][i], 0, 0]);
    return fit('remote', 0.094, ['key travel', 'battery cover', 'housing gradient', 'navigation rocker'], { art, fill: housing });
  }
  if (kind === 'desktop' && width > 1.8) {
    const cut = Array.from(spans.r).findIndex((x, y) => y > h * 0.6 && x - spans.l[y] < w * 0.96);
    if (cut < 0) return photo('no foot');
    const dark = Uint8Array.from(mask, (v, i) => v && i < w * cut && img.d[i * 4] < 80);
    const ports = pieces(dark, w, h).list.filter(p => p.n > 8 && p.y0 > 3 && p.y1 < cut - 2).map(({ x0, x1, y0, y1 }) => [(x0 + x1 + 1 - w) / 2 / h, 1 - (y0 + y1 + 1) / 2 / h, (x1 + 1 - x0) / h, (y1 + 1 - y0) / h].map(round));
    if (!ports.length) return photo('no distinct front sockets');
    const mesh = median(Array.from(img.d.subarray(4 * w * cut)).filter((_, i) => i % 4 === 1)) > 65;
    return fit('computer', width, ['vent spacing', 'socket interiors', 'corner radii', 'indicator placement'], { ports, mesh, seam: round(1 - cut / h), fill: fill() });
  }
  if (kind === 'speaker' && width < 0.45 && /flip/i.test(title)) {
    const art = [print(img, (r, g, b, x, y) => x > 0.14 && x < 0.85 && y > 0.25 && y < 0.72 && g > 85, '#9b958f', 24)];
    if (!art[0].path) return photo('missing badge');
    const clean = Uint8Array.from(mask, (on, i) => on && img.d[i * 4 + 1] < 76);
    const textile = fill(clean);
    textile.down = textile.down.filter(([y]) => y < 200 || y > 800);
    return fit('tower', width, ['grille weave', 'end radiators', 'rear controls', 'spine'], { profile: radial(spans, h), fill: textile, art });
  }
  if (kind === 'earbuds' && width > 0.86 && width < 1.08) {
    // An open case has a horizontal rim just below the sound ports.
    const edge = Array.from({ length: h }, (_, y) => y < h * 0.3 || y > h * 0.55 ? 0 :
      Array.from({ length: w }, (_, x) => Math.abs(img.d[(y * w + x) * 4 + 1] - img.d[((y - 1) * w + x) * 4 + 1])).reduce((a, b) => a + b));
    const seam = round(1 - edge.indexOf(Math.max(...edge)) / h);
    if (seam < 0.5 || seam > 0.68) return photo('case line unclear');
    return fit('buds', spec ? spec.mm[2] * width / spec.mm[0] : 0.445, ['lid shell and stop', 'earpiece wells', 'hinge', 'earbud curvature', 'charging port'], { seam });
  }
  if (kind === 'speaker' && /homepod|echo dot/i.test(title)) {
    const orb = /echo/i.test(title);
    if (!orb) {
      const red = spec.mm[0] > spec.mm[1];
      return fit('pod', spec.mm[2] / spec.mm[1], ['knit pitch', 'diffuser diameter and recess', 'foot', 'illumination', 'power connection and omitted cable', 'yarn colour and reflections', 'profile between measured extrema'], { width: spec.mm[0] / spec.mm[1], red, camera: { angles: [red ? .285 : .301, 0, 0], limits: [.024, 0, 0], distance: red ? 5 : 3.95, horizon: red ? .47 : .139, from: 'top disc minor axis, shoulder and base curvature' } });
    }
    const textile = fill();
    if (orb) {
      // Median yarn colour underestimates the bright threads on a dark grille.
      textile.down = [[0, '#232326'], [145, '#19191b'], [420, '#232326'], [710, '#252629'], [995, '#202124']];
    } else {
      // Exclude the lighted touch surface from the yarn colour.
      textile.down = textile.down.filter(([y]) => y > 120);
      textile.levels[0] = textile.levels[1];
    }
    return fit(orb ? 'orb' : 'pod', width, ['grille weave', 'base', 'top controls', 'diffuser', 'grille seam', 'illumination gradient'], { profile: radial(spans, h), fill: textile });
  }
  if (kind === 'camera' && width < 0.75) {
    return fit('monitor', spec ? width * spec.mm[2] / spec.mm[0] : width * .93, ['mounted height from photo', 'tilt range', 'mount', 'optics', 'housing curvature']);
  }
  if (kind === 'controller' && /xbox|dualsense/i.test(title) && width > 1.35 && width < 1.6) {
    const offset = /xbox/i.test(title);
    const sections = [];
    // Paired vertical spans. A lengthwise roll underneath each grip keeps
    // the two handles round as the central bridge narrows.
    for (let x = 0; x < w / 2; x += 4) {
      const columns = [x, w - 1 - x].map(i => {
        let y = 0, b = h - 1;
        while (y < h && !mask[y * w + i]) y++;
        while (b >= 0 && !mask[b * w + i]) b--;
        return [y, b + 1];
      });
      const boxEdge = (columns[0][0] + columns[1][0]) / 2 / h;
      const shoulder = Math.abs(x - w / 2) > h * 0.33;
      const top = shoulder ? Math.max(offset ? 0.04 : 0.055, boxEdge) : boxEdge;
      const foot = 1 - (columns[0][1] + columns[1][1]) / 2 / h;
      if (1 - top > foot) sections.push([(w / 2 - x) / h, foot, 1 - top].map(round));
    }
    const red = img.d[4 * (Math.floor(h * 0.2) * w + Math.floor(w * 0.3))] > 110;
    const art = offset ? [
      print(img, (r, g, b, x, y) => x > 0.44 && x < 0.56 && y < 0.2 && r > 150, '#ffffff'),
      print(img, (r, g, b, x, y) => x > 0.63 && x < 0.9 && y > 0.14 && y < 0.45 && r > 92 && r - g > 52 && r - b > 34 && x > 0.787, '#ec4754', 7, 0.5),
      print(img, (r, g, b, x, y) => x > 0.63 && x < 0.9 && y > 0.14 && y < 0.45 && g > 80 && g - b > 41 && g - r > 18 && y > 0.319, '#81c440', 7, 0.5),
      print(img, (r, g, b, x, y) => x > 0.63 && x < 0.9 && y > 0.12 && y < 0.45 && r > 132 && g > 112 && g - b > 63 && y < 0.234, '#ffe441', 7, 0.5),
      print(img, (r, g, b, x, y) => x > 0.63 && x < 0.9 && y > 0.14 && y < 0.45 && b > 105 && b - r > 55 && x < 0.722, '#13a5ea', 7, 0.5)
    ] : [
      print(img, (r, g, b, x, y) => ((x > 0.69 && x < 0.93) || (x > 0.09 && x < 0.27)) && y > 0.133 && y < 0.44 && g > (red ? 62 : 85), red ? '#ea6087' : '#96989a', 10, 0.54),
      print(img, (r, g, b, x, y) => x > 0.466 && x < 0.534 && y > 0.444 && y < 0.522 && g < 12, '#070809', 8, 0.56)
    ];
    if (offset) art.push(print(img, (r, g, b, x, y) => x > 0.39 && x < 0.61 && y > 0.24 && y < 0.38 && g > 110, '#acacac', 5, 0.48));
    return fit('pad', 0.56, ['grip curvature', 'stick wells', 'light pipe', 'projection of controls', 'shell split', 'trigger angle', 'stick travel', 'control sizes and positions', 'button springs', 'finish gradients'], { sections, art, offset, red });
  }
  if (kind === 'controller' && width < 1.05 && width > 0.9) {
    const art = [print(img, (r, g, b, x, y) => x > 0.035 && x < 0.965 && y > 0.07 && y < 0.96 && g < 69 - 20 * y, '#303033', 16, 0.74),
    print(img, (r, g, b, x, y) => y < 0.05 && g > 178, '#f8f8fa', 15)];
    return fit('mat', spec ? spec.mm[1] / spec.mm[2] : .036, ['rubber underside', 'surface relief', 'centre module'], { art, fill: fill(Uint8Array.from(mask, (v, i) => v && img.d[i * 4 + 1] > 70)) });
  }
  if (['phone', 'tablet', 'laptop'].includes(kind)) return photo('overlapping device views');
  if (kind === 'headphones') return photo('headband and ear cups occluded');
  if (kind === 'input') return photo('key grid or legends unresolved');
  if (kind === 'controller') return photo('packaging or screen obscures device');
  return photo('no reliable reconstruction');
}

// Find keycaps from the connected interiors between gutters. Reject incomplete
// grids. Text is traced only inside each key, never filled from a layout.
function keyboard({ w, h, d }, mask) {
  for (const dark of [false, true]) {
    const field = Uint8Array.from(mask, (on, i) => on && (dark ? d[4 * i + 1] < 70 : d[4 * i + 1] > 168));
    const caps = pieces(field, w, h).list.filter(p => p.n > w * w * 0.00065 && p.y1 - p.y0 > w * 0.017 && p.y1 - p.y0 < w * 0.08 && p.x1 - p.x0 > w * 0.028 && p.x1 - p.x0 < w * 0.45);
    if (caps.length < 76 || caps.length > 83) continue;
    const ink = new Float32Array(w * h);
    for (const { x0, x1, y0, y1 } of caps) {
      for (let y = y0 + 5; y < y1 - 2; y++)for (let x = x0 + 3; x < x1 - 2; x++) {
        const v = d[4 * (y * w + x) + 1];
        ink[y * w + x] = Math.max(0, Math.min(1, dark ? (v - 53) / 51 : (235 - v) / 42));
      }
    }
    const loops = contours(ink, w, h, 5);
    let paths = '';
    for (const tolerance of [0.29, 0.37, 0.44, 0.51]) {
      paths = loops.map(loop => linePath(loop, tolerance, ([x, y]) => [x * 4, y * 4])).join('');
      if (paths.length <= 11500) break;
    }
    if (paths.length > 11500) continue;
    const keys = caps.map(({ x0, x1, y0, y1 }) => [x0, y0, x1 + 1 - x0, y1 + 1 - y0]);
    return { dark, keys, legends: paths };
  }
}

function calibration(model, width, spec, ratio) {
  if (!spec) return;
  const [w, h, d] = spec.mm;
  const camera = (angles, limits, from) => ({ angles, limits, from });
  if (model === 'pad' && h > d) return camera([-.14, 0, 0], [.18, 0, 0], 'grip separation and overall height');
  if (model === 'computer') return camera([-Math.max(0, 1 / width - h / w) - .007, 0, 0], [.001, 0, 0], 'base and top edges');
  if (model === 'tower') return camera([-.112, 0, 0], [.024, 0, 0], 'end cap ellipses');
  if (model === 'deck' || model === 'mouse' || model === 'keyboard' || model === 'orb' || model === 'pod') {
    const pitch = model === 'deck' ? .45 : model === 'orb' ? .36 : model === 'pod' ? .21 : 0;
    return camera([pitch, 0, 0], [model === 'deck' ? .009 : pitch ? .18 : .07, 0, 0], 'outer edges, axial symmetry and aspect');
  }
  if (model === 'slab') return h > 2 * w ? { ...camera([0, Math.acos(Math.min(1, width * h / w)) + .04, 0], [.009, .14, .012], 'rail spacing and top edge slope'), distance: 5.34, horizon: .02 } : camera([0, 0, 0], [.04, .05, 0], 'display edges');
  if (model === 'notebook') return { ...camera([0, 0, 0], [.006, 0, 0], 'screen and base corners'), distance: round(.5 * (1 + ratio) / (1 - ratio)), horizon: .04 };

}
