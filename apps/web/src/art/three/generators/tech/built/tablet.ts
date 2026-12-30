/** Kindle Paperwhite (2024) or general flat tablet with metal body, glass, keys and ports. */
import * as T from 'three';
import { badge } from '../devices';
import { box, look, rrect, slab, turned, type Maker, type P3 } from './core';

const PAGES = [
  ['Chapter One', 'The harbor was quiet when the last boat came in. Nobody had expected it before morning, and the lamps along the wall were already out. Mara counted the ropes, then counted them again, and waited for the bell. It rang twice. She picked up the lantern and walked to the end of the pier, where the water was flat and dark, and the boat turned slowly toward her light.'],
  ['', 'There was only one man on deck. He threw the line without a word, and she caught it as she had caught a thousand others. The rope was dry. That was the first strange thing. The second was the crate behind him, tied down with more care than the boat itself. She looked at the crate, then at the hills, where the first gray of the day had started to show, and asked him where he had been.'],
];

function legacyTablet(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.skirt = 1;
  const [W, H, D, r, rim] = k.a('body') as [number, number, number, number, number], [sw, sh, sr] = k.a('screen') as P3, n = k.fast ? 6 : 14;
  const metal = look(c.metal!, { rough: .5, metal: .35, print: 0 }), glass = look('#050506', { rough: .12, coat: .6, print: 0 }), shown = look('#0a0a0c', { rough: .16, coat: .5, print: 1, tol: .5, graze: .05, glow: .95 }), ink = look('#0c0c0e', { rough: .6, print: 0 }), rear = look(c.rear!, { rough: .55, metal: .2, print: 0 });
  const plate = (w: number, h: number, q: number, d: number, soft: number, z: number, m: T.Material) => k.add(slab((i) => rrect(w - 2 * i, h - 2 * i, Math.max(.05, q - i), n), d, soft, soft, 4), m, g, [0, 0, z], .5);
  plate(W, H, r, D, .07, 0, metal);
  plate(W - 2 * rim, H - 2 * rim, r - rim, .04, .015, D / 2 + .004, glass);
  plate(W - .24, H - .24, r - .12, .02, .008, -D / 2 + .004, rear);
  k.add(slab((i) => rrect(sw - 2 * i, sh - 2 * i, Math.max(.05, sr - i), n), .012, 0, 0, 1), shown, g, [0, 0, D / 2 + .022], .5);
  const disc = (R: number, x: number, y: number, z: number, d: number, m: T.Material, parent: T.Object3D = g, s = 40) => k.add(turned([[R, -d], [R, d * .6], [R - Math.min(.03, R * .2), d], [0, d]], s), m, parent, [x, y, z], .5);
  disc(.09, W / 2 - (W - sw) / 4 - .03, 0, D / 2 + .024, .004, look('#15161c', { rough: .2, print: 0 }));
  const back = new T.Group(); back.rotation.y = Math.PI; g.add(back);
  const cx = -W / 2 + 1.72, cy = H / 2 - 1.72, z = D / 2;
  const eye = (x: number, y: number, from: number, s = 1) => { for (const [R, v, u] of [[.5, '#17181d', .014], [.4, '#07080b', .02], [.2, '#141726', .027]] as [number, string, number][]) disc(R * s, x, y, from + u, .004, look(v, { rough: .2, coat: .5, print: 0 }), back, 48); };
  if ('plate' in k.f) {
    // iPad Pro: a raised square with the lens, the depth scanner, the flash, a sensor and a microphone.
    const S = k.n('plate'), px = -W / 2 + .3 + S / 2, py = H / 2 - .3 - S / 2, top = z + .2;
    k.add(slab((i) => rrect(S - 2 * i, S - 2 * i, .95 - i, n), .2, .05, 0, 4), rear, back, [px, py, z + .1], .5);
    for (const [y, s] of [[.62, 1], [-.62, .82]] as const) { disc(.62 * s, px - .6, py + y, top, .03, metal, back, 48); disc(.56 * s, px - .6, py + y, top + .03, .008, glass, back, 48); }
    eye(px - .6, py + .62, top + .03);
    disc(.34, px + .72, py + .05, top, .006, look('#e9e4d4', { rough: .5, print: 0 }), back, 32);
    disc(.2, px + .72, py + .85, top, .006, glass, back, 24); disc(.07, px + .72, py - .75, top, .004, ink, back, 16);
  } else {
    disc(.86, cx, cy, z, .1, metal, back, 56); disc(.76, cx, cy, z + .1, .012, glass, back, 56);
    eye(cx, cy, z + .1);
    disc(.07, cx, cy - 1.45, z + .003, .004, ink, back, 16);
  }
  const logo = badge(); logo.scale(H, H, 1); k.add(logo, look(c.logo!, { rough: .2, metal: .6, print: 0 }), back, [0, 0, z + .018], 0);
  // The keyboard contacts: on the back, or on the edge of the plain iPad.
  if (!('plain' in k.f)) for (const u of [-.8, 0, .8]) disc(.14, u, -H / 2 + 1.35, z + .002, .005, look('#b7b3b2', { rough: .4, metal: .5, print: 0 }), back, 24);
  const hole = (u: number, end: number, w: number) => { const e = new T.Group(); e.position.set(u, end * H / 2, 0); e.rotation.x = -end * Math.PI / 2; g.add(e); return k.add(slab((i) => rrect(w - 2 * i, .16 - 2 * i, .08, 4), .02, 0, 0, 1), ink, e, [0, 0, .002], .5); };
  for (const end of [1, -1]) for (const s of [-1, 1]) for (let i = 0; i < 9; i++) hole(s * (3.1 + i * .3), end, .16);
  hole(0, -1, .9);
  const key = (w: number, at: P3, turn: P3) => { const e = new T.Group(); e.position.set(...at); e.rotation.set(...turn); g.add(e); const b = k.add(box(w, .3, .1, .14, .03), metal, e, [0, 0, .015], .5); k.joint(b, 'Press a key', (t) => { b.position.z = .015 - .035 * t; }, true); };
  key(1.15, [W / 2 - 2.3, H / 2, 0], [-Math.PI / 2, 0, 0]);
  for (const y of [9.3, 7.95]) { const e = new T.Group(); e.position.set(W / 2, y, 0); e.rotation.set(0, Math.PI / 2, 0); g.add(e); const b = k.add(box(.3, 1.15, .1, .14, .03), metal, e, [0, 0, .015], .5); k.joint(b, 'Press a key', (t) => { b.position.z = .015 - .035 * t; }, true); }
  k.mark('tl', -sw / 2, sh / 2, D / 2); k.mark('tr', sw / 2, sh / 2, D / 2); k.mark('bl', -sw / 2, -sh / 2, D / 2); k.mark('br', sw / 2, -sh / 2, D / 2);
}

export function tablet(k: Maker, c: Record<string, string>) {
  if ('body' in k.f) return legacyTablet(k, c);
  const g = k.group, W = 12.76 * k.n('wide'), H = 17.67, D = 0.78, r = k.n('corner'), e = k.n('edge');
  g.userData.warp = 'all';
  const shell = look('#227a6f', { rough: 0.55, print: 0.94, tol: 0.4, graze: 0.3 });
  const dark = look('#121314', { rough: 0.35, print: 0 }), metal = look('#8fb8b1', { metal: 0.5, rough: 0.35, print: 0 });
  k.add(slab((i) => rrect(W - 2 * i, H - 2 * i, Math.max(r - i, 0.01), 12, k.n('pow')), D, e, 0.1, 10), shell, g, [0, 0, 0], 0.9);
  const face = k.add(box(W - 0.16, H - 0.16, 0.05, r - 0.08, 0.02, 0.02, 10), dark, g, [0, 0, -D / 2]);
  face.name = 'face';
  const w = 10.67, h = 14.22, y = 0.62;
  const page = (n: number) => k.canvas(768, 1024, (ctx, x, z) => {
    ctx.fillStyle = '#d9d8d2'; ctx.fillRect(0, 0, x, z);
    ctx.fillStyle = '#26262a';
    let at = 150;
    const [title, text] = PAGES[n]!;
    if (title) { ctx.font = '600 50px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText(title, x / 2, 190); ctx.textAlign = 'left'; at = 300; }
    ctx.font = '34px Georgia, serif';
    let line = '';
    for (const word of (text + ' ' + PAGES[1 - n]![1]).split(' ')) {
      if (ctx.measureText(line + word).width > x - 150) { if (at > z - 130) break; ctx.fillText(line, 75, at); at += 52; line = ''; }
      line += word + ' ';
    }
    ctx.font = '24px Arial'; ctx.fillStyle = '#5c5c60'; ctx.fillText(n ? 'Page 2' : 'Page 1', 75, z - 50); ctx.fillText(n ? '2%' : '1%', x - 120, z - 50);
  });
  const sheets = [0, 1].map((n) => {
    const map = page(n);
    const m = k.add(new T.PlaneGeometry(w, h), look('#ffffff', { map, print: 0, rough: 0.9 }), g, [0, y, -D / 2 - 0.03], 0);
    m.rotation.y = Math.PI;
    return m;
  });
  k.joint(sheets[0]!, 'Turn the page', (t) => { sheets[0]!.visible = t < 0.5; sheets[1]!.visible = t >= 0.5; });
  k.joint(sheets[1]!, 'Turn the page', () => {}, true);
  const low = (m: T.Mesh, x: number) => { m.position.set(x, -H / 2, 0); m.rotation.x = Math.PI / 2; return m; };
  low(k.add(box(0.94, 0.32, 0.06, 0.15, 0.02), dark), k.n('socket'));
  const key = low(k.add(box(1, 0.2, 0.06, 0.1, 0.02), metal), k.n('key'));
  k.joint(key, 'Press the button', (t) => { key.position.y = -H / 2 + 0.03 * t; }, true);
  k.mark('TL', -W / 2, H / 2, 0); k.mark('BR', W / 2, -H / 2, 0);
}
