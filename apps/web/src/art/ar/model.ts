/**
 * OWNER: art. Life-size 3D bottles from photo cutouts, for AR Quick Look. Loaded only when an AR
 * button is tapped (it pulls in three.js).
 *
 * A bottle is its outline (contour.ts) extruded into a slab with rounded edges: the photo on the
 * front, the same photo seen through the glass from behind, and a glass edge in the juice's
 * colour. It reads as the real bottle from the front and the sides, which is how a bottle on a
 * desk is seen. Any product cutout works the same way. Height is the item's real height
 * (`display.heightCm` from its category).
 */
import * as THREE from 'three';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { readableImage, surfaceMaps } from '../glass/surfaceCache';
import { largestBlob, realHeightM, simplify, traceContour, type Point } from './contour';

export interface BottleSource {
  image: HTMLImageElement;
  heightCm: number | null;
}

/** One bottle, standing on its base at the origin, facing +z. Null if the photo can't be read. */
export async function bottleModel({ image: shown, heightCm }: BottleSource): Promise<THREE.Group | null> {
  // The exporter draws the texture to a canvas, so it needs a photo whose pixels can be read.
  const image = await readableImage(shown);
  if (!image) return null;
  const maps = await surfaceMaps(image);
  if (!maps) return null;
  const { width: mw, height: mh } = maps;
  const inside = new Uint8Array(mw * mh);
  for (let i = 0; i < mw * mh; i++) inside[i] = maps.regions[i * 4 + 3]! > 0 ? 1 : 0;
  const outline = simplify(traceContour(largestBlob(inside, mw, mh), mw, mh), 0.8);
  if (outline.length < 3) return null;

  // Silhouette extent, so the model's height is the bottle's, not the photo's.
  let top = mh;
  let bottom = 0;
  for (const [, y] of outline) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const H = realHeightM(heightCm);
  const s = H / Math.max(1, bottom - top + 1);
  const toShape = ([x, y]: Point) => new THREE.Vector2((x + 0.5 - mw / 2) * s, (bottom + 0.5 - y) * s);
  const shape = new THREE.Shape(outline.map(toShape));

  let minX = Infinity;
  let maxX = -Infinity;
  for (const p of shape.getPoints()) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
  }
  const width = maxX - minX;
  const depth = Math.max(0.012, width * 0.38);
  const bevel = Math.min(0.004, width * 0.04);

  // Caps map straight onto the photo: shape coordinates back to the photo's UVs.
  const uv = (x: number, y: number) => new THREE.Vector2(x / s / mw + 0.5, 1 - (bottom + 0.5 - y / s) / mh);
  const uvGenerator = {
    generateTopUV(_g: THREE.ExtrudeGeometry, v: number[], a: number, b: number, c: number) {
      return [uv(v[a * 3]!, v[a * 3 + 1]!), uv(v[b * 3]!, v[b * 3 + 1]!), uv(v[c * 3]!, v[c * 3 + 1]!)];
    },
    generateSideWallUV() {
      return [new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(1, 1), new THREE.Vector2(0, 1)];
    },
  };
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.6,
    // Inward: the rounded edge stays inside the photo's outline, so no edge rims the front.
    bevelOffset: -bevel * 0.6,
    bevelSegments: 3,
    curveSegments: 4,
    UVGenerator: uvGenerator,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.computeVertexNormals();

  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.25, metalness: 0, alphaTest: 0.5 });
  const [r, g, b] = maps.tint;
  // The sides are glass: lightly tinted by the juice, see-through.
  const glassTint = new THREE.Color(r, g, b).lerp(new THREE.Color(1, 1, 1), 0.55);
  const edge = new THREE.MeshStandardMaterial({ color: glassTint, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.45 });
  const mesh = new THREE.Mesh(geometry, [face, edge]);
  mesh.name = 'bottle';
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

/** The user's collection as one shelf unit: boards of oak, bottles standing on them, life-size. */
export async function shelfModel(bottles: BottleSource[], perShelf = 4): Promise<THREE.Group | null> {
  const models = (await Promise.all(bottles.slice(0, 24).map(bottleModel))).filter((m): m is THREE.Group => m !== null);
  if (models.length === 0) return null;
  const rows = Math.ceil(models.length / perShelf);
  const gap = 0.05;
  const widths = models.map((m) => new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).x);
  const rowWidth = Math.max(...Array.from({ length: rows }, (_, r) => widths.slice(r * perShelf, r * perShelf + perShelf).reduce((a, w) => a + w + gap, gap)));
  const boardDepth = 0.2;
  const boardThick = 0.018;
  const rowGap = 0.24;
  const oak = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.62, 0.46, 0.3), roughness: 0.7 });
  const unit = new THREE.Group();
  for (let r = 0; r < rows; r++) {
    const y = r * rowGap;
    const board = new THREE.Mesh(new THREE.BoxGeometry(rowWidth, boardThick, boardDepth), oak);
    board.position.set(0, y - boardThick / 2, 0);
    unit.add(board);
    let x = -rowWidth / 2 + gap;
    for (let i = r * perShelf; i < Math.min(models.length, r * perShelf + perShelf); i++) {
      const m = models[i]!;
      m.position.set(x + widths[i]! / 2, y, 0);
      unit.add(m);
      x += widths[i]! + gap;
    }
  }
  return unit;
}

/** USDZ for AR Quick Look, anchored to a horizontal surface (a table, a desk, the floor). */
export async function toUsdz(model: THREE.Object3D): Promise<Blob> {
  const scene = new THREE.Scene();
  scene.add(model);
  // The exporter writes each object's matrix, which three only updates on render: without this,
  // every bottle on a shelf would export at the origin, stacked.
  scene.updateMatrixWorld(true);
  const exporter = new USDZExporter();
  const data = await exporter.parseAsync(scene, {
    quickLookCompatible: true,
    ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } },
  });
  return new Blob([data], { type: 'model/vnd.usdz+zip' });
}
