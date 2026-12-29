import * as T from 'three';
import { lathe, profile } from '../turned';
import { Kit, Motion, add, block, satin } from './kit';

// Both the colour and the normal come from the two crossing yarns.
// Integrate distance along the meridian to carry the weave over the lip.
function textile(k: Kit, geo: T.BufferGeometry, r: number, red: boolean) {
  const uv = geo.attributes.uv!, p = geo.attributes.position!;
  const n = red ? 96 : 146;
  const stride = p.count / 97;
  let arc = 0;
  for (let j = 0; j < stride; j++) {
    if (j) arc += Math.hypot(p.getY(j) - p.getY(j - 1), p.getZ(j) - p.getZ(j - 1));
    for (let u = 0; u <= 96; u++)uv.setXY(u * stride + j, u * n / 96, arc * n / (2 * Math.PI * r));
  }
  const size = 64;
  function tile(normal: boolean) {
    const data = new Uint8Array(size * size * 4);
    const height = (x: number, y: number) => {
      const a = Math.PI * (x + y) / size, b = Math.PI * (x - y) / size;
      return Math.max(Math.cos(a) ** 10 * (.87 + .13 * Math.cos(b)), Math.cos(b) ** 10 * (.87 - .13 * Math.cos(a)));
    };
    for (let y = 0; y < size; y++)for (let x = 0; x < size; x++) {
      const h = height(x, y), i = 4 * (y * size + x);
      if (normal) {
        const v = new T.Vector3(7 * (height(x - 1, y) - height(x + 1, y)), 7 * (height(x, y - 1) - height(x, y + 1)), 1).normalize();
        data.set([(1 + v.x) * 127, (1 + v.y) * 127, (1 + v.z) * 127, 255], i);
      } else data.set(red ? [83 + 153 * h, 1 + 13 * h ** 3, 3 + 17 * h ** 3, 255] : [3 + 211 * h, 4 + 227 * h, 6 + 238 * h, 255], i);
    }
    const map = new T.DataTexture(data, size, size);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.anisotropy = 4;
    map.generateMipmaps = true;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.magFilter = T.LinearFilter;
    map.needsUpdate = true;
    k.textures.push(map);
    return map;
  }
  const skin = new T.MeshPhysicalMaterial({ map: tile(false), normalMap: tile(true), specularIntensity: red ? .005 : .016, roughness: .64, envMapIntensity: .23 });
  skin.color.setScalar(red ? 1.13 : .061);
  skin.customProgramCacheKey = () => red ? 'red knit' : 'midnight knit';
  skin.onBeforeCompile = s => {
    s.vertexShader = 'varying float level;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlevel=position.y;');
    s.fragmentShader = 'varying float level;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      ${red ? '' : 'outgoingLight*=mix(.96,clamp((texture2D(map,vMapUv).g-.17)*2.6,.23,1.85),smoothstep(.929,.969,level));'}
      float rim=1.-abs(dot(normalize(vViewPosition),normalize(vNormal)));
      outgoingLight*=${red ? 'vec3(.64,.35,.46)*(.94+.63*rim-.39*smoothstep(.43,.8,level)+.53*smoothstep(.86,1.,level))' : 'vec3(.83,1.,1.07)*(.58+1.77*rim+2.2*smoothstep(.948,1.,level))'};
      ${red ? 'outgoingLight+=vec3(.255,.001,.006)*(.89-level*.14)+vec3(.041,.009,.011)*smoothstep(.49,.98,level)+vec3(.21,.05,.065)*smoothstep(.88,1.,level);' : ''}
      #include <opaque_fragment>`);
  };
  return skin;
}

export function homepod(k: Kit) {
  const [w, h] = k.fit.spec!.mm;
  const a = w / (2 * h), mini = !!k.fit.red;
  const r = a * (mini ? .514 : .556);
  // The mini is a ball cut flat top and bottom, so its wall is one smooth arc.
  const ball = Array.from({ length: 29 }, (_, i) => { const y = .045 + i * (.945 / 28); return [Math.sqrt(Math.max(0, a * a - (y - .505) ** 2)), y] as [number, number]; });
  const shell = profile(mini ? [
    [0, .027], [.254, .027], ...ball, [r + .045, 1, .012], [r + .009, 1, .006], [r, .974], [r, .963], [0, .963]
  ] : [
    [0, .013], [.265, .013], [.349, .045, .04], [.406, .137, .056], [.414, .257, .046], [a, .496, .03],
    [a, .556, .022], [.409, .777, .058], [.391, .886, .05], [.344, .962, .045], [.276, 1, .016], [r + .012, .999, .009], [r, .98], [r, .972], [0, .972]
  ]);
  const geo = lathe(shell, 96);
  // The mini knit is the same all round: the print is mirrored to the back,
  // so it never ends in a flat seam at the sides.
  const knit = add(k.group, geo, textile(k, geo, a, mini));
  if (mini) knit.userData.fold = Math.PI / 3;
  const trim = satin(mini ? 0x9c0617 : 0x1b1c21);
  add(k.group, new T.CylinderGeometry(a * .46, a * .43, mini ? .032 : .018, 72), trim, 0, mini ? .016 : .009);
  const lead = new T.Group();
  if (mini) {
    // The captive braid exits low at the rear. Keep its loose length
    // coiled on the table, behind the enclosure as in the hero view.
    const points = [new T.Vector3(0,.122,-.392),new T.Vector3(0,.112,-.509),new T.Vector3(-.052,.036,-.634)];
    for(let j=0;j<=224;j++) {
      const t=j*Math.PI/16;
      points.push(new T.Vector3(.339*Math.sin(t),.018+j*.00098,.339*Math.cos(t)-1.022));
    }
    points.push(new T.Vector3(.125,.262,-.647),new T.Vector3(.04,.282,-.59),new T.Vector3(-.19,.267,-.67),new T.Vector3(-.254,.292,-.739));
    const cable=new T.CatmullRomCurve3(points);
    add(lead,new T.TubeGeometry(cable,332,.015,8),satin(0xc90e22,0,.87));
    add(lead,new T.CylinderGeometry(.034,.034,.128,24),trim,-.257,.292,-.795).rotation.x=Math.PI/2;
    add(lead,block(.075,.032,.07,.015),satin(0xbcbabd,.72),-.257,.292,-.889);
    add(lead,block(.064,.02,.003,.009),trim,-.257,.292,-.925);
  }
  if (!mini) {
    const socket = add(k.group, new T.CylinderGeometry(.039, .036, .017, 40), trim, 0, .145, -.401);
    socket.rotation.x = -Math.PI / 2 + .166;
    add(socket, new T.CylinderGeometry(.026, .026, .002, 32), satin(0x08080a), 0, .009);
  }
  const y = mini ? .975 : .983;
  add(k.group, new T.CylinderGeometry(r, r, .014, 96), trim, 0, y - .00735);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  const light = c.createLinearGradient(0, 0, 256, 0);
  [mini ? '#907dff' : '#183157', mini ? '#c2defa' : '#7aa3c7', '#f0f2ec', mini ? '#fddcda' : '#e9b9b6', mini ? '#fc926e' : '#75424d'].forEach((v, j) => light.addColorStop(j / 4, v));
  c.fillStyle = light; c.fillRect(0, 0, 256, 256);
  if (!mini) {
    const tint = c.createLinearGradient(0, 0, 0, 256);
    tint.addColorStop(0, '#121427cc'); tint.addColorStop(.19, '#ffffff30');
    tint.addColorStop(.5, '#bbbcc252'); tint.addColorStop(.60, '#24263b39');
    tint.addColorStop(.93, '#251c2ddb'); tint.addColorStop(1, '#272330de');
    c.fillStyle = tint; c.fillRect(0, 0, 256, 256);
  }
  const vignette = c.createRadialGradient(128, 104, 5, 128, 118, 128);
  vignette.addColorStop(0, mini ? '#ffffffaa' : '#ffffff35'); vignette.addColorStop(.49, '#fff7fb00'); vignette.addColorStop(1, mini ? '#ff9c6955' : '#181b2ac4');
  c.fillStyle = vignette; c.fillRect(0, 0, 256, 256);
  c.fillStyle = mini ? '#a00e17' : '#70747f';
  for (const x of [58, 198]) c.fillRect(x - 14, 126, 28, 4);
  c.fillRect(196, 114, 4, 28);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  k.textures.push(map);
  const diffuser = new T.CylinderGeometry(r, r, .0007, 96);
  const surface = diffuser.attributes.position!;
  for (let i = 0; i < surface.count; i++) {
    diffuser.attributes.uv!.setXY(i, .5 + surface.getX(i) / (2 * r), .5 - surface.getZ(i) / (2 * r));
  }
  add(k.group, diffuser, new T.MeshBasicMaterial({ map, toneMapped: false }), 0, y - .0003);
  // Published dimensions describe the enclosure, excluding the cable.
  const item = k.item(mini ? 1.31 : 1.52);
  if (mini) {
    k.group.add(lead);
    item.frame.width = Math.hypot(2*a, a+1.4)*1.31;
  }
  return item;
}

// Staggered circular perforations on the front half of a rubber capsule.
export function pill(k: Kit) {
  const [width, height, depth] = k.fit.spec!.mm;
  const half = width / height / 2, a = half - .5;
  const shell = new T.CapsuleGeometry(.498, 2 * a, 24, 84).rotateZ(Math.PI / 2);
  const finish = satin(0xc3b2a7, .05, .58);
  const body = add(k.group, shell, finish, 0, .5);
  body.scale.z = depth / height;
  const pos = [], uv = [], tri = [];
  for (let i = 0; i <= 104; i++) {
    const s = (i / 52 - 1) * (a + .72);
    const angle = Math.max(0, Math.abs(s) - a) * 2;
    const r = .501 * Math.cos(angle);
    for (let j = 0; j <= 72; j++) {
      const t = (j / 72 - .5) * 2.79 * Math.min(1, Math.sqrt((1.44 - angle) * 10)) + .18;
      pos.push(Math.sign(s) * (Math.min(a, Math.abs(s)) + .501 * Math.sin(angle)), r * Math.sin(t), r * Math.cos(t) * depth / height);
      uv.push(s * 41, (t - .18) * .5 * 23.7);
      const m = i * 73 + j;
      if (i * j) tri.push(m - 74, m - 1, m, m - 74, m, m - 73);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(tri); geo.computeVertexNormals();
  const tile = new Uint8Array(64 * 112 * 4);
  for (let j = 0; j < 112; j++)for (let i = 0; i < 64; i++) {
    const r = Math.min(Math.hypot(i - 32, j - 56), Math.hypot(Math.min(i, 64 - i), Math.min(j, 112 - j)));
    const l = r < 17 ? 3 : r < 23 ? 87 : 255;
    tile.set([l, l, l, 255], 4 * (i + 64 * j));
  }
  const map = new T.DataTexture(tile, 64, 112);
  map.wrapS = map.wrapT = T.RepeatWrapping; map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter; map.magFilter = T.LinearFilter;
  map.needsUpdate = true; k.textures.push(map);
  add(k.group, geo, new T.MeshStandardMaterial({ color: 0xc7b29c, metalness: .28, roughness: .54, emissive: 0x413126, emissiveMap: map, map, bumpMap: map, bumpScale: .0013 }), 0, .5);
  const gold = satin(0xdbbd9c, .55, .32);
  const badge = new T.Group(); badge.position.set(0, .569, .507); badge.rotation.x = -.14; k.group.add(badge);
  add(badge, new T.TorusGeometry(.052, .014, 10, 48), gold);
  add(badge, new T.CapsuleGeometry(.014, .115, 6, 12), gold, -.052, .057);
  add(k.group, new T.BoxGeometry(a * 2, .021, .2), finish, 0, .011);
  for (const x of [-.53, -.22, .36, .58]) {
    const key = add(k.group, new T.CylinderGeometry(.051, .051, .012, 28), finish, x, .998);
    k.joints.push(new Motion(k.host, key, 'Press key', t => { key.position.y = .998 - .005 * t; }, 28, true));
  }
  add(k.group, new T.CapsuleGeometry(.021, .09, 6, 12).rotateZ(Math.PI / 2), satin(0x211c19), 0, .5, -.49);
  add(k.group, new T.TorusGeometry(.056, .012, 8, 24).rotateY(Math.PI / 2), finish, half - .008, .5, 0);
  return k.item(.91);
}
