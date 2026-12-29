/** The PuttOut mat: turf with its white marks laid on as thin shapes, a bound edge, a ball and a putter. 1 unit = 10 cm; it runs away along -z. */
import * as T from 'three';
import { box, look, rrect, slab, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';
import { plate, ring } from './mats';

const PI = Math.PI;
/** The maker's mark, one outline per letter with its holes, as x and z in thousandths. */
const LOGO: number[][][] = [[[1728,-669,1745,-660,1793,-662,2309,-782,2313,-808,2295,-822,2099,-867,2076,-878,1840,-934,1806,-936,1797,-918,1822,-855,1822,-806,1794,-749,1733,-686]],[[-1719,-930,-1738,-940,-1790,-939,-1807,-927,-2318,-824,-2328,-816,-2329,-798,-2295,-775,-1847,-668,-1839,-679,-1849,-738,-1839,-796,-1818,-833,-1723,-916]],[[565,-686,582,-666,606,-659,1021,-657,1047,-664,1103,-796,1137,-903,1139,-932,1101,-940,1065,-925,1005,-754,993,-742,731,-735,657,-747,662,-784,710,-926,693,-940,642,-939,619,-893,561,-710]],[[1698,-937,1455,-943,1210,-938,1190,-915,1182,-872,1200,-860,1375,-855,1379,-835,1325,-684,1335,-664,1373,-659,1408,-674,1469,-852,1486,-860,1628,-855,1674,-861,1687,-871,1699,-898]],[[-2,-715,9,-679,52,-659,448,-660,483,-679,512,-722,561,-864,565,-911,550,-932,521,-943,109,-939,76,-915,52,-877],[469,-849,444,-759,424,-739,116,-737,93,-750,120,-840,141,-859,451,-866]],[[-14,-930,-20,-940,-31,-945,-76,-947,-128,-944,-161,-949,-186,-946,-196,-948,-204,-955,-206,-964,-191,-998,-192,-1020,-202,-1032,-227,-1037,-236,-1035,-248,-1026,-291,-962,-300,-953,-314,-946,-330,-944,-352,-947,-382,-941,-410,-946,-448,-941,-500,-943,-508,-948,-511,-957,-492,-999,-492,-1021,-497,-1030,-505,-1035,-531,-1036,-543,-1031,-554,-1021,-598,-955,-609,-946,-688,-941,-719,-943,-733,-940,-744,-934,-750,-925,-751,-915,-742,-896,-727,-885,-683,-876,-678,-869,-680,-860,-708,-834,-759,-796,-812,-763,-844,-752,-868,-738,-906,-734,-916,-738,-925,-749,-929,-772,-927,-799,-918,-830,-901,-864,-898,-882,-902,-892,-910,-901,-936,-909,-946,-906,-960,-897,-1023,-821,-1073,-782,-1135,-746,-1189,-733,-1208,-732,-1220,-736,-1236,-752,-1239,-772,-1188,-879,-1184,-896,-1191,-914,-1207,-921,-1224,-917,-1239,-910,-1263,-876,-1292,-821,-1315,-769,-1319,-740,-1318,-727,-1306,-698,-1283,-673,-1243,-660,-1207,-658,-1128,-670,-1038,-726,-1016,-744,-1007,-746,-999,-738,-990,-705,-974,-685,-950,-670,-905,-659,-865,-664,-811,-683,-740,-727,-710,-749,-698,-753,-690,-745,-685,-722,-675,-698,-651,-671,-620,-661,-561,-659,-521,-664,-486,-676,-465,-687,-420,-719,-384,-737,-375,-730,-364,-703,-354,-689,-340,-675,-326,-666,-306,-659,-266,-653,-188,-661,-148,-680,-101,-710,-78,-735,-75,-745,-78,-755,-89,-762,-104,-762,-155,-737,-191,-724,-231,-715,-250,-714,-283,-722,-295,-729,-306,-742,-315,-767,-314,-783,-306,-803,-288,-837,-258,-876,-241,-888,-175,-896,-102,-895,-78,-900,-43,-901,-30,-905,-20,-912,-15,-920],[-362,-882,-359,-874,-362,-864,-396,-824,-439,-780,-481,-751,-523,-734,-569,-729,-595,-734,-610,-747,-612,-757,-607,-783,-589,-827,-563,-864,-543,-882,-531,-885,-464,-889,-399,-886,-378,-890,-370,-889]],[[-765,-1203,-781,-1221,-812,-1248,-892,-1279,-983,-1299,-1031,-1307,-1056,-1307,-1101,-1318,-1205,-1316,-1240,-1319,-1274,-1315,-1295,-1318,-1418,-1305,-1455,-1298,-1481,-1297,-1523,-1288,-1653,-1253,-1668,-1246,-1686,-1231,-1690,-1223,-1689,-1214,-1685,-1207,-1675,-1201,-1646,-1193,-1521,-1226,-1422,-1240,-1399,-1246,-1299,-1253,-1273,-1251,-1212,-1254,-1120,-1251,-1097,-1245,-979,-1232,-939,-1219,-887,-1199,-858,-1174,-852,-1159,-855,-1147,-866,-1126,-892,-1101,-939,-1077,-964,-1072,-993,-1060,-1062,-1042,-1102,-1040,-1132,-1032,-1250,-1026,-1332,-1016,-1344,-1024,-1344,-1038,-1315,-1092,-1272,-1162,-1268,-1175,-1269,-1191,-1275,-1201,-1286,-1207,-1302,-1208,-1319,-1200,-1335,-1186,-1425,-1040,-1448,-1017,-1470,-1012,-1547,-1013,-1576,-1017,-1602,-1017,-1637,-1024,-1655,-1022,-1660,-1014,-1659,-1003,-1653,-994,-1644,-987,-1602,-974,-1569,-967,-1507,-961,-1496,-954,-1491,-943,-1498,-923,-1580,-801,-1628,-740,-1649,-706,-1655,-691,-1652,-678,-1639,-666,-1618,-659,-1583,-662,-1568,-670,-1530,-725,-1400,-942,-1389,-953,-1342,-963,-1248,-964,-1161,-969,-1127,-976,-1073,-976,-948,-998,-887,-1019,-856,-1033,-806,-1061,-763,-1104,-750,-1131,-747,-1155,-752,-1174]]];

export function puttmat(k: Maker, c: Record<string, string>) {
  k.group.userData.skirt = 1; k.group.userData.warp = 'all';
  const g = new T.Group(); g.position.z = 6; k.group.add(g); // the centre lies up the mat, so that the lens reaches its far end
  const [W, L, hem] = k.a('mat') as P3, sy = .12, rows = k.a('rows') as P2;
  const own = { print: .92, tol: .7, graze: .3 };
  const pile = k.canvas(256, 256, (d) => {
    const im = d.createImageData(256, 256); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, v = Array.from({ length: 65536 }, rnd), at = (x: number, y: number) => v[((y + 256) % 256) * 256 + (x + 256) % 256]!;
    const tone = new T.Color(c.turf!).convertLinearToSRGB();
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const n = (at(x, y) * 2 + at(x + 1, y) + at(x, y + 1) + at(x, y + 2)) / 5 - .5, i = 4 * (y * 256 + x); [tone.r * 255 + n * 46, tone.g * 255 + n * 74, tone.b * 255 + n * 46].forEach((q, j) => { im.data[i + j] = q; }); im.data[i + 3] = 255; }
    d.putImageData(im, 0, 0);
  });
  if (pile) { pile.wrapS = pile.wrapT = T.RepeatWrapping; pile.anisotropy = 16; }
  const turf = look(pile ? '#ffffff' : c.turf!, { rough: .96, print: 0, ...(pile ? { map: pile } : {}) }), white = look(c.line!, { rough: .9, print: 0 }), cord = look(c.hem!, { rough: .95, print: 0 }), black = look('#141416', { rough: .4, ...own }), dark = look(c.strip!, { rough: .6, print: 0 });
  // Turf, with a rubber base just inside the bound edge.
  const top = new T.PlaneGeometry(W, L, 6, 40), uv = top.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * W / 2.2, uv.getY(i) * L / 2.2);
  const flat = new T.Group(); flat.rotation.x = -PI / 2; flat.position.y = sy; g.add(flat); // its y runs up the mat
  k.add(top, turf, flat, [0, L / 2, 0], 0);
  k.add(new T.BoxGeometry(W + hem, L + hem, .06, 6, 40, 1), look('#1c1d1f', { rough: .95, print: 0 }), flat, [0, L / 2, -sy + .03], 0);
  // The bound edge: one soft cord round all four sides.
  const at = rrect(W + hem, L + hem, .07, k.fast ? 3 : 7), path: P3[] = [];
  at.forEach(([x, y], i) => { const [u, v] = at[(i + 1) % at.length]!, m = Math.max(1, Math.round(Math.hypot(u - x, v - y) / (k.fast ? 6 : 1.2))); for (let j = 0; j < m; j++) path.push([x + (u - x) * j / m, y + (v - y) * j / m, 0]); });
  k.add(sweep(path, () => ring(1, k.fast ? 6 : 12).map(([a, b]) => [a * hem * .56, b * .085] as P2), [0, 0, 1], true), cord, flat, [0, L / 2, -.035], .8);
  // White marks. They stand a hair off the turf so that they stay clean at any distance.
  const lay = (out: P2[], holes: P2[][] = []) => { const s = new T.Shape(out.map(([a, b]) => new T.Vector2(a, b))); for (const h of holes) s.holes.push(new T.Path(h.map(([a, b]) => new T.Vector2(a, b)))); return k.add(new T.ShapeGeometry(s, 1), white, flat, [0, 0, .012], 0); };
  const bar = (x0: number, x1: number, y0: number, y1: number) => k.add(new T.PlaneGeometry(x1 - x0, y1 - y0, 1, Math.max(1, Math.round(y1 - y0))), white, flat, [(x0 + x1) / 2, (y0 + y1) / 2, .012], 0);
  const [first, step] = rows, t = .036;
  for (let i = 0; i < 7; i++) { const y = first + step * i; for (const s of [-1, 1]) bar(s > 0 ? 1.85 : -2.3, s > 0 ? 2.33 : -1.82, y - t, y + t);
    if (i < 2) for (let j = -5; j < 6; j++) bar(j * .322 - .09, j * .322 + .09, y - t, y + t); else if (i === 3) { bar(-.39, .41, y - t, y + t); bar(-.02, .05, y - 1.28, y + .3); } else if (i < 6) bar(-.07, .08, y - t, y + t); }
  for (const x of [-1.03, 1.04]) { bar(x - .037, x + .037, first - 1.24, first + step * 3 + .48); bar(x - .025, x + .025, first + step * 6 - .1, first + step * 6 + .4); }
  // The target ring: whole on the near side, dashed on the far one.
  const [ry, rr] = k.a('ring') as P2, arc = (a: number, b: number, n: number) => lay([...ring(rr + .035, n, .01, ry, a, b), ...ring(rr - .035, n, .01, ry, a, b).reverse()]);
  arc(PI * .97, PI * 2.03, 40); for (let i = 0; i < 5; i++) arc(PI * (.1 + i * .175), PI * (.2 + i * .175), 8);
  for (const far of [false, true]) for (const letter of LOGO) { const [out, ...holes] = letter.map((l) => Array.from({ length: l.length / 2 }, (_, i) => { const x = l[2 * i]! / 1000, y = -l[2 * i + 1]! / 1000; return (far ? [-x, L - y + k.n('logo')] : [x, y]) as P2; })); lay(out!, holes); }
  // The dark strip along the right side, with its white outline.
  const [p0, p1] = k.a('side') as P2, half = W / 2 + hem * .8, E = L + hem * .5;
  k.add(plate([[half, -hem * .6], [p0, -hem * .6], [p1, E], [half, E]], [], .05, .008), dark, flat, [0, 0, -sy + .026], .5);
  const edge = (a: P2, b: P2) => { const d = [b[0] - a[0], b[1] - a[1]], m = Math.hypot(d[0]!, d[1]!), n = [-d[1]! / m * .015, d[0]! / m * .015]; k.add(plate([[a[0] + n[0]!, a[1] + n[1]!], [a[0] - n[0]!, a[1] - n[1]!], [b[0] - n[0]!, b[1] - n[1]!], [b[0] + n[0]!, b[1] + n[1]!]], [], .01, 0), white, flat, [0, 0, -sy + .057], 0); };
  edge([p0 - .03, -hem * .6], [p1 - .03, E]); edge([p0 - .45, -hem * .6 + .03], [p0 - .02, -hem * .6 + .03]); edge([p1 - .75, E - .05], [p1 - .02, E - .05]);
  // The black stop behind the far end.
  const [s0, s1, sh] = k.a('stop') as P3, w = s1 - s0, lump = smooth([[s0, .02], [s0 + w * .2, .06], [s0 + w * .42, sh * .3], [s0 + w * .56, sh * .62], [s0 + w * .64, sh * .97], [s0 + w * .8, sh], [s0 + w * .87, sh * .6], [s0 + w, sh * .28], [s0 + w * 1.02, .02]], 48) as P2[];
  k.add(plate(lump, [], .5, .05), dark, g, [0, 0, -L - hem - .3], .5);
  // Ball.
  const [bx, gap, br] = k.a('ball') as P3, [hx, hz, hw, hd, hh] = k.a('head') as [number, number, number, number, number], bz = hz - br - gap; // it rests just off the putter's face
  const dimple = k.canvas(256, 128, (d) => { d.fillStyle = '#808080'; d.fillRect(0, 0, 256, 128); for (let j = 0; j < 14; j++) { const w = Math.max(1, Math.round(26 * Math.sin((j + .5) / 14 * PI))); for (let i = 0; i < w; i++) { d.fillStyle = '#5c5c5c'; d.beginPath(); d.ellipse((i + (j % 2) * .5) * 256 / w, (j + .5) * 128 / 14, 3.4 / Math.sin((j + .5) / 14 * PI), 3.2, 0, 0, 7); d.fill(); } } }, true);
  k.add(new T.SphereGeometry(br, 40, 28), look('#f4f4f2', { rough: .35, coat: .3, print: 0, ...(dimple ? { bump: dimple, bumpScale: 1.2 } : {}) }), g, [bx, sy + br, bz], 0);
  // Putter: a face bar, a low flange with a curved back, a rounded bumper at each end, the neck and the shaft.
  const head = new T.Group(); head.position.set(hx, sy, hz); g.add(head);
  k.add(box(hw, hh, hd * .42, .04, .03), black, head, [0, hh / 2 + .01, hd * .21], .5);
  const base = new T.Group(); base.rotation.x = -PI / 2; head.add(base); const h2 = hw / 2;
  k.add(slab((i) => [...smooth([[-h2 + i, -hd * .3], [-h2 + i, -hd * .75], [-h2 + .1 + i * .5, -hd + .05 + i], [-h2 + .3, -hd + .04 + i], [-h2 + .52, -hd - .04 + i], [0, -hd - .1 + i], [h2 - .52, -hd - .04 + i], [h2 - .3, -hd + .04 + i], [h2 - .1 - i * .5, -hd + .05 + i], [h2 - i, -hd * .75], [h2 - i, -hd * .3]], 60) as P2[]], hh * .5, .03, .03, 3), black, base, [0, 0, hh * .26], .5);
  for (const s of [-1, 1]) k.add(slab((i) => rrect(.34 - 2 * i, hd * .62 - 2 * i, .13 - i, 8), hh * .72, .05, .02, 4), black, base, [s * (h2 - .18), -hd * .69, hh * .37], .5);
  k.add(box(.52, hh * .8, hd * .62, .03, .02), look('#060607', { rough: .7, ...own }), head, [k.n('mid'), hh * .42, hd * .4], .5);
  const [nx, tx, ty, tz] = k.a('shaft') as [number, number, number, number], foot: P3 = [hx + nx, sy + hh * .8, hz + .1], bend: P3 = [hx + nx - .02, sy + hh + .62, hz + .08], turn: P3 = [hx + nx - .1, sy + hh + .85, hz + .07], end: P3 = [tx, ty, tz];
  k.add(sweep(smooth([foot, [foot[0], foot[1] + .3, foot[2]], bend, turn], 16) as P3[], () => rrect(.17, .17, .05, 4), [0, 0, 1]), black, g, [0, 0, 0], .5);
  const along = new T.Vector3(end[0] - turn[0], end[1] - turn[1], end[2] - turn[2]), rod = new T.Group(); rod.position.set(...turn); rod.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), along.clone().normalize()); g.add(rod); const S = along.length();
  k.add(turned([[.075, -.12], [.085, -.08], [.085, .28], [.075, .3], [.052, .31], [.052, S - 1.7], [.06, S - 1.66], [.074, S - .06], [.055, S], [0, S]], k.fast ? 12 : 28), look('#17171a', { rough: .22, coat: .7, print: 0 }), rod, [0, 0, 0], .5);
  k.mark('nl', -W / 2, sy, 0, g); k.mark('nr', W / 2, sy, 0, g); k.mark('fl', -W / 2, sy, -L, g); k.mark('fr', W / 2, sy, -L, g); k.mark('pn', p0, .05, hem * .6, g); k.mark('pf', p1, .05, -E, g); k.mark('ball', bx, sy + br, bz, g); k.mark('hl', hx - h2, sy, hz + hd - .1, g); k.mark('hr', hx + h2, sy, hz + hd - .1, g); k.mark('neck', ...turn, g); k.mark('end', ...end, g); k.mark('stop', s0 + w * .72, sh, -L - hem - .3, g);
}
