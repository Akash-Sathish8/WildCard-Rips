/**
 * Perfume and wallet decals. dressed.ts calls it, for the app and for batch.ts; nothing else should.
 * Unskinned items keep their original factory.
 *
 * JSON example: "skin":{"file":"the-id.skin.webp","parts":["cap","body"]}
 * Image = apply(photo,item.view,PAD) cropped to remove PAD on all four
 * edges. Transparent outside print/metal on clear glass. Default parts are
 * cap, collar, body, base and leather. Optional box [left,bottom,width,height]
 * in fitted units for a cropped decal. Remove replaced paths from item.art.
 */
import * as THREE from 'three';
import type { Part, ThreeItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';

export interface Skin {
  file: string;
  /** The pattern carried round the sides and back, lettering filled in from beside it. */
  back?: string;
  /** Where the print fades out as the surface turns away: [gone, full] of the normal's z. */
  facing?: [number, number];
  parts?: Part['kind'][];
  box?: [number, number, number, number];
  opacity?: number;
  /** The back picture goes once round the item (left edge = behind, middle = front) and covers it whole. */
  turn?: boolean;
  /** Without turn: the same full cover, the picture seen from the front, side and back alike. */
  whole?: boolean;
  /** The back picture holds two: left half front and back, right half the sides. */
  sheet?: boolean;
  /** A folding wallet: the back picture is the leather of its other cover. */
  rear?: boolean;
  /** A picture for the pieces beside the neck (extras with `piece`), seen through from behind. */
  piece?: string;
  /** A box that stands turned (side.yaw): the back picture follows its own faces. */
  yaw?: number;
  /** The spray button under the cap stays plain metal. */
  plainNozzle?: boolean;
  /** A patch of the photo with no lettering, [left,top,right,bottom] in shares of it: the sides and back repeat it. */
  tile?: [number, number, number, number];
  /** The same for the cap. */
  capTile?: [number, number, number, number];
  /** How far a face may turn away before the front picture ends: gone at, whole from. */
  fade?: [number, number];
}

type Make = (host: StageHost) => Item;
type Fitted = ThreeItem & { skin?: Skin };

/** Built of its own solid parts (mesh.ts), not a part laid over a generator's bottle (capMesh.ts, which has a file). */
const solid = (item: Fitted): { paint?: string; painted?: HTMLImageElement } | undefined => {
  const { mesh } = item as { mesh?: { parts?: unknown; paint?: string; painted?: HTMLImageElement } };
  return mesh?.parts ? mesh : undefined;
};

/** Looks at a turned box in its own frame. */
const turned = (yaw: number) => {
  const [c, s] = [Math.cos((yaw * Math.PI) / 180), Math.sin((yaw * Math.PI) / 180)].map((v) => v.toFixed(5));
  return `around.xz = vec2(around.x * ${c} - around.z * ${s}, around.z * ${c} + around.x * ${s}); lean.xz = vec2(lean.x * ${c} - lean.z * ${s}, lean.z * ${c} + lean.x * ${s}); place.x = (around.x - skinBox.x) / skinBox.z;`;
};

export async function withSkin(item: Fitted, make: Make | null, address = `/three-items/${item.id}.json`): Promise<Make | null> {
  const spec = item.skin;
  if (!spec || !make) return make;
  const url = new URL(address, location.href);
  if (url.origin !== location.origin || spec.file !== item.id + '.skin.webp' || !/^[\w-]+\.skin\.webp$/.test(spec.file)) {
    throw new Error('Invalid item skin');
  }
  const image = new Image();
  image.src = new URL(spec.file, url).href;
  await image.decode();
  if (Math.max(image.naturalWidth, image.naturalHeight) > 1024) throw new Error('Oversize item skin');
  let back: HTMLImageElement | undefined;
  if (spec.back) {
    if (spec.back !== item.id + '-back.skin.webp') throw new Error('Invalid item skin');
    back = new Image();
    back.src = new URL(spec.back, url).href;
    await back.decode();
  }
  let own: HTMLImageElement | undefined;
  if (spec.piece) {
    if (spec.piece !== item.id + '-piece.skin.webp') throw new Error('Invalid item skin');
    own = new Image();
    own.src = new URL(spec.piece, url).href;
    await own.decode();
  }
  // A clear bottle's second picture is the paint of its own glass, not a decal for the back.
  const mesh = solid(item);
  if (mesh?.paint && back && mesh.paint === spec.back) {
    mesh.painted = back;
    back = undefined;
  }
  return (host) => {
    const model = make(host);
    applySkin(model, item, image, back, own);
    return model;
  };
}

/** Use the closed pose once. The skin then travels with its own part, even
 * when the cap comes off or a leaf folds over. Never project onto the lining. */
export function applySkin(model: Item, item: Fitted, image: HTMLImageElement, back?: HTMLImageElement, own?: HTMLImageElement): void {
  const spec = item.skin;
  /** Degrees it stands turned: said of its skin (a turned box) or of the whole item. */
  const yaw = spec?.yaw ?? (item as { yaw?: number }).yaw;
  if (!spec) return;
  model.sync();
  const root = model.group;
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const wallet = item.category === 'wallets' && !solid(item);
  const scale = model.frame.height / 4000;
  const rect = spec.box ?? [item.left, 0, item.width, 4000];
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  const behind = back && new THREE.Texture(back);
  const single = own && new THREE.Texture(own);
  for (const t of [behind, single]) {
    if (t) Object.assign(t, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 4, needsUpdate: true });
  }
  const plain = solid(item) ? [0.02, 0.3] as const : [0.14, 0.61] as const;
  const targets: THREE.Mesh[] = [];
  const names: Record<string, Part['kind']> = { glass: 'body', collar: 'collar', cap: 'cap', nozzle: 'cap', base: 'base' };
  const cover = root.getObjectByName('cover-edge')?.parent;
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || mesh.name === 'letters') return;
    const part = wallet ? 'leather' : names[mesh.name];
    if (spec.plainNozzle && mesh.name === 'nozzle') return;
    if (!part || (spec.parts && !spec.parts.includes(part))) return;
    if (wallet && (!mesh.geometry.hasAttribute('seen') || !mesh.material.userData?.seen || (cover && mesh.parent !== cover && !mesh.userData.spine && !(spec.rear && mesh.parent!.scale.z < 0)))) return;
    targets.push(mesh);
  });
  for (const mesh of targets) {
    const piece = !!single && !!mesh.userData.piece;
    const round = piece ? undefined : behind;
    const tile = (mesh.name === 'cap' || mesh.name === 'nozzle' ? spec.capTile : spec.tile) ?? null;
    const rear = !!(wallet && spec.rear && round && mesh.parent!.scale.z < 0);
    const pose = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const normals = new THREE.Matrix3().getNormalMatrix(pose);
    const material = new THREE.MeshPhysicalMaterial({
      roughness: wallet ? 0.56 : 0.36, specularIntensity: 0.22, envMapIntensity: 0.45,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      opacity: spec.opacity ?? 1,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.skinMap = { value: piece ? single : rear ? round : texture };
      if (tile) shader.uniforms.skinTile = { value: new THREE.Vector4(...tile) };
      shader.uniforms.skinPose = { value: pose };
      shader.uniforms.skinFrame = { value: new THREE.Vector3(item.left, item.width, 4000).multiplyScalar(scale) };
      shader.uniforms.skinNormal = { value: normals };
      shader.uniforms.skinBox = { value: new THREE.Vector4(...rect).multiplyScalar(scale) };
      if (round && !wallet) shader.uniforms.skinRound = { value: round };
      shader.vertexShader = `
        uniform vec3 skinFrame; uniform mat4 skinPose; uniform mat3 skinNormal; uniform vec4 skinBox;
        varying vec3 decal; ${round && !wallet ? 'varying vec3 around; varying vec3 lean; varying vec2 place;' : ''} ${tile ? 'varying vec2 flank;' : ''}
        ${wallet ? 'attribute vec2 seen;' : ''}
      ` + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec2 p = ${wallet ? 'vec2(seen.x * skinFrame.y + skinFrame.x, (1.0 - seen.y) * skinFrame.z)' : '(skinPose * vec4(position, 1.0)).xy'};
        vec2 st = (p - skinBox.xy) / skinBox.zw;
        decal = vec3(st.x, 1.0 - st.y, ${mesh.userData.spine ? '1.0' : `${rear ? 'abs' : ''}(normalize(skinNormal * normal).z)`});
        ${round && !wallet && spec.whole ? 'around = (skinPose * vec4(position, 1.0)).xyz; lean = normalize(skinNormal * normal); place = decal.xy;' + (yaw ? turned(yaw) : '') : round && !wallet ? `vec3 q = (skinPose * vec4(position, 1.0)).xyz; vec3 m = normalize(skinNormal * normal);
        around = vec3(abs(m.x) > abs(m.z) ? 0.5 + q.z * sign(m.x) / skinBox.z : st.x, 1.0 - st.y, 1.0 - abs(m.y));` : ''}
        // A side face repeats the patch by its depth, not by the width it does not have.
        ${tile ? 'flank = vec2(abs(normalize(skinNormal * normal).x), ((skinPose * vec4(position, 1.0)).z - skinBox.x) / skinBox.z);' : ''}
      `);
      shader.fragmentShader = (round && !wallet ? 'uniform sampler2D skinRound; uniform vec4 skinBox; uniform vec3 skinFrame; varying vec3 around; varying vec3 lean; varying vec2 place;\n' : '') + (tile ? 'uniform vec4 skinTile; varying vec2 flank;\n' : '') + 'uniform sampler2D skinMap; varying vec3 decal;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `
          #include <map_fragment>
          vec4 ink = texture2D(skinMap, decal.xy);
          float facing = ${piece ? '1.0' : `smoothstep(${(spec.facing?.[0] ?? spec.fade?.[0] ?? plain[0]).toFixed(3)}, ${(spec.facing?.[1] ?? spec.fade?.[1] ?? plain[1]).toFixed(3)}, decal.z)`};
          vec2 margin = min(decal.xy, 1.0 - decal.xy);
          float covered = ink.a * facing * step(0.0, min(margin.x, margin.y));
          ${round && !wallet && spec.whole ? `float lid = step(0.02, 1.0 - abs(lean.y));
          ${spec.turn
            ? 'vec2 spot = vec2(0.5 + atan(around.x - skinFrame.x - skinFrame.y * 0.5, around.z) / 6.2831853, place.y);'
            : `vec2 spot = vec2(place.x, place.y); bool flank = abs(lean.x) > abs(lean.z);
          if (flank) spot.x = 0.5 + around.z * sign(lean.x) / skinBox.z;
          ${spec.sheet ? 'spot.x = 0.5 * clamp(spot.x, 0.004, 0.996) + (flank ? 0.5 : 0.0);' : ''}`}
          vec4 other = textureGrad(skinRound, spot, vec2(0.001, 0.0), vec2(0.0, 0.001));
          float under = other.a * lid;
          float share = facing * step(0.0, min(margin.x, margin.y));
          covered = mix(under, ink.a, share);
          ink.rgb = mix(other.rgb * under, ink.rgb * ink.a, share) / max(covered, 0.002);` : round && !wallet ? `vec4 other = texture2D(skinRound, around.xy);
          float rest = (1.0 - smoothstep(-0.05, 0.35, decal.z)) * other.a * smoothstep(0.15, 0.4, around.z);
          ink.rgb = mix(other.rgb, ink.rgb, covered / max(covered + rest, 0.001));
          covered += rest;` : ''}
          diffuseColor.a *= covered;
          ${tile ? `// Where the photo did not look: the patch, mirrored from edge to edge so no seam shows.
            vec2 size = skinTile.zw - skinTile.xy;
            vec2 at = vec2(flank.x > 0.7 ? flank.y : decal.x, decal.y);
            vec2 q = abs(mod((at - skinTile.xy) / size, 2.0) - 1.0);
            vec4 patch_ = texture2D(skinMap, skinTile.xy + (1.0 - q) * size);
            float away = (1.0 - facing) * patch_.a;
            ink.rgb = mix(ink.rgb, patch_.rgb, away / max(away + diffuseColor.a, 0.001));
            diffuseColor.a = max(diffuseColor.a, away);` : ''}
          if (diffuseColor.a < 0.002) discard;
          // Soften the extremes of baked illumination, retain live studio reflections.
          vec3 pigment = ink.rgb * (1.0 - 0.07 * smoothstep(vec3(0.68), vec3(1.0), ink.rgb)) + 0.0006;
          diffuseColor.rgb = pigment * 0.22;
        `)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += pigment * 0.84;');
    };
    material.customProgramCacheKey = () => 'catalog decal ' + wallet + rear + !!mesh.userData.spine + !!round + !!spec.turn + !!spec.whole + !!spec.sheet + spec.fade + spec.facing + yaw + piece + !!tile + !!solid(item);
    const decal = new THREE.Mesh(mesh.geometry, material);
    decal.name = 'letters';
    decal.raycast = () => {};
    decal.renderOrder = 3;
    decal.frustumCulled = mesh.frustumCulled;
    mesh.add(decal);
  }
  const dispose = model.dispose?.bind(model);
  model.dispose = () => {
    texture.dispose();
    behind?.dispose();
    single?.dispose();
    dispose?.();
  };
}
