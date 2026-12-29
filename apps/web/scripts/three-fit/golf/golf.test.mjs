import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { onTestFinished, test } from 'vitest';
import { pack, project, solveBox } from '../lib/golf.mjs';
import { unpack } from '../../../src/art/three/generators/golf/finish.ts';
import { kindOf, generatorFor } from '../../../src/art/three/generators/golf/index.ts';

const dir = new URL('../../../three-items-golf/', import.meta.url);
const records = readdirSync(dir).filter(f => !f.startsWith('_') && f.endsWith('.json')).map(file => {
  const data = readFileSync(new URL(file, dir));
  return { bytes: data.length, item: JSON.parse(data) };
});

test('closed paths preserve signed half-unit deltas across moves', () => {
  const loop = [[45, 90], [3000, 0.5], [1, 3], [0, 0]];
  const events = [];
  const draw = {
    moveTo: (x, y) => events.push(['M', x, y]),
    lineTo: (x, y) => events.push(['L', x, y]),
    closePath: () => events.push(['Z']),
  };
  unpack(pack(loop) + pack(loop), draw);
  const expected = [['M', 91, 181], ['L', 6001, 2], ['L', 3, 7], ['L', 1, 1], ['Z']];
  assert.deepEqual(events, [...expected, ...expected]);
  assert.throws(() => unpack(pack(loop).slice(0, -1), draw), /Truncated/);
});

/** Long outlines and many small parts, measured, not padding: up to 36 KB here is about 6 KB over the wire,
 * and one item loads at a time. Only these; every other item keeps the small limit. */
const LONG = new Set([
  'golf-izzo-titan-hitting-net',
  'golf-puttout-medium-putting-mat',
  'wallets-frye-logan-leather-billfold-wallet-cognac',
  'golf-cleveland-cbz-tour-satin-wedge',
  'golf-cleveland-rtx-6-zipcore-tour-satin-wedge',
  'golf-cleveland-rtz-black-satin-wedge',
  'golf-ping-s259-chrome-wedge',
  'golf-titleist-vokey-sm10-tour-chrome-wedge',
  'golf-titleist-vokey-sm11-black-vapor-flight-lines-wedge',
  'golf-titleist-vokey-sm11-jet-black-wedge',
  'golf-titleist-vokey-sm11-tour-chrome-wedge',
]);
test('size, inferred dimensions, and fallback dispatch', () => {
  assert.ok(records.length);
  for (const { item, bytes } of records) {
    assert.ok(bytes <= (LONG.has(item.id) ? 36 * 1024 : 15000), item.id);
    if (!item.model) {
      assert.ok(item.flags.length);
      assert.equal(generatorFor(item), null);
      continue;
    }
    assert.equal(kindOf(item), item.model.shape);
    assert.equal(generatorFor({ ...item, flags: ['uneven shape'] }), null);
    for (const key of ['heightCm', 'depthCm', 'back', 'inside']) {
      if (!(key in item.model)) continue;
      assert.equal(item.model[key].by, 'script');
      assert.ok(item.model[key].confidence < 1);
    }
  }
});

// Stub canvas painting only. Use the actual fitted meshes, springs and part transforms.
function canvasStub() {
  const noop = () => { };
  const ctx = { save: noop, restore: noop, translate: noop, scale: noop, quadraticCurveTo: noop, clip: noop, rect: noop, fillRect: noop, roundRect: noop, fillText: noop, drawImage: noop, putImageData: noop, beginPath: noop, moveTo: noop, lineTo: noop, arc: noop, closePath: noop, fill: noop, stroke: noop };
  globalThis.document = { createElement: () => ({ width: 512, height: 512, getContext: () => ctx }) };
  const prevPath = globalThis.Path2D;
  if (!prevPath) globalThis.Path2D = class { };
  globalThis.ImageData = class { };
  onTestFinished(() => { delete globalThis.document; delete globalThis.ImageData; if (!prevPath) delete globalThis.Path2D; });
}

test('mechanisms settle, reverse, and stop requesting frames', () => {
  canvasStub();
  const tested = new Set();
  for (const { item } of records) {
    const shape = kindOf(item);
    if (!['carton', 'fork', 'tripod', 'watch'].includes(shape)) continue;
    const model = generatorFor(item)({ reduced: false, changed() { } });
    function settle() {
      assert.ok(model.busy());
      for (let i = 0; i < 240 && model.busy(); i++) {
        model.step(1 / 120);
        model.sync();
      }
      assert.ok(!model.busy(), item.id);
    }
    const start = model.state();
    for (const { id } of model.actions()) {
      model.act(id, true);
      settle();
      assert.notDeepEqual(model.state(), start);
      model.act(id, true);
      settle();
      assert.deepEqual(model.state(), start);
      tested.add(shape);
    }
    if (shape === 'watch') {
      const press = model.grab({ object: model.small[0] });
      settle();
      assert.ok(model.state().keys[0] > 0);
      press.end(false);
      settle();
      assert.deepEqual(model.state(), start);
      tested.add(shape);
    }
    model.dispose();
  }
  assert.ok(['carton', 'fork'].every((s) => tested.has(s)));
});

test('camera recovers known depth and horizontal field on either side', () => {
  // Six silhouette corners of an upright box. The left arm loses
  // 1/12 of its height and the right loses 1/6 at their far ends.
  const h = 600, w = 810;
  for (const flip of [false, true]) {
    const edge = flip ? 720 : 90;
    const mask = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - edge) * (flip ? -1 : 1);
      const loss = dx < 0 ? -dx * 50 / 90 : dx * 100 / 720;
      for (let y = Math.round(loss * 0.4); y < h - Math.round(loss * 0.6); y++) mask[y * w + x] = 1;
    }
    const camera = solveBox(mask, w, h);
    const sign = flip ? 1 : -1;
    assert.equal(Math.sign(camera.yaw), sign);
    assert.ok(Math.abs(camera.horizon - 0.4) < 0.01);
    assert.ok(Math.abs(camera.ridge * h - edge) < 4);
    // Expected dimensions follow from equal verticals and perpendicular
    // edges. Squared focal length equals -dx1*dx2 / (dz1*dz2).
    const a = 405 / 550 - 315 / 600, b = 405 / 500 + 315 / 600;
    const f2 = a * b * 11 * 5;
    assert.ok(Math.abs(camera.depth - Math.sqrt(a * a + f2 / 121)) < 0.024);
    assert.ok(Math.abs(camera.width - Math.sqrt(b * b + f2 / 25)) < 0.025);
    const [x, y] = project(camera, sign * camera.depth, 0);
    assert.ok(Math.abs(x * h - (flip ? w : 0)) < 0.1);
    assert.ok(Math.abs(y * h - 20) < 3);
  }
});

test('both ends and all levels of a speaker bar share the same axis', () => {
  canvasStub();
  for (const { item } of records) {
    const p = item.model?.prism;
    // The fitted items keep only a camera here.
    if (!p || !p.radius) continue;
    assert.ok(p.radius > p.rim && 2 * p.radius < Math.min(p.width, p.depth));
    assert.ok(p.focal / p.scale > 1);
    const model = generatorFor(item)({});
    const attr = model.group.children[0].geometry.attributes.position;
    const levels = new Map();
    for (let i = 0; i < attr.count; i++) {
      const y = attr.getY(i);
      const line = levels.get(y) ?? [];
      line.push([attr.getX(i), attr.getZ(i)]);
      levels.set(y, line);
    }
    const rings = [...levels.entries()].sort(([a], [b]) => a - b);
    const height = rings.at(-1)[0];
    const straight = rings.filter(([y]) => y > 0.05 * height && y < 0.95 * height);
    assert.ok(straight.length > 2);
    for (const [, points] of straight) assert.deepEqual(points, straight[0][1]);
    model.dispose();
  }
});

test('carton lid stays rectangular and its walls have the solved proportions', () => {
  canvasStub();
  const cartons = records.filter(({ item }) => kindOf(item) === 'carton');
  assert.ok(cartons.length);
  for (const { item } of cartons) {
    const model = generatorFor(item)({ reduced: true, changed() {} });
    const lid = model.group.children[0];
    const height = item.model.heightCm.value / 10;
    const { width, depth } = item.model.camera;
    const face = lid.children[0].geometry;
    face.computeBoundingBox();
    const { min, max } = face.boundingBox;
    assert.ok(Math.abs((max.x - min.x) / height - width) < 1e-6);
    assert.ok(Math.abs(max.z / height - depth / 2) < 1e-6);
    const positions = face.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i);
      assert.ok(Math.min(Math.abs(y), Math.abs(y - height)) < 1e-6);
    }
    model.dispose();
  }
});

test('club assemblies have a full-length shaft, finite solids and an idle pose', () => {
  canvasStub();
  const clubs = records.filter(({item}) => ['driver','putter','wedge'].includes(item.model?.shape));
  for (const {item} of clubs) {
    const model = generatorFor(item)({reduced:true, changed() {}});
    const parts = new Map();
    model.group.traverse(o => {
      if (!o.isMesh) return;
      parts.set(o.name, o);
      const position = o.geometry.attributes.position;
      assert.ok(position.count > 0 && position.array.every(Number.isFinite), item.id + ' ' + o.name);
      assert.ok(o.geometry.attributes.normal.array.every(Number.isFinite), item.id + ' ' + o.name);
      if (o.geometry.index) assert.ok(o.geometry.index.array.every(k => k < position.count), item.id);
    });
    for (const name of ['hosel','shaft','rubber grip','grip cap']) assert.ok(parts.has(name), item.id + ' ' + name);
    const shaft = parts.get('shaft').geometry;
    shaft.computeBoundingSphere();
    assert.ok(shaft.boundingSphere.radius * model.group.scale.x * 2 > item.model.heightCm.value * 0.055, item.id);
    assert.ok(!model.busy());
    assert.equal(item.skin.file, item.id+'.skin.webp');
    assert.ok(Math.max(item.skin.width, item.skin.height)<=1024);
    assert.ok(item.model.equipment.references.some(url => url.startsWith('https://')), item.id);
    const image = parts.get('hosel').material.userData.seen;
    let disposed = false;
    image.addEventListener('dispose', () => { disposed = true; });
    model.dispose();
    assert.ok(disposed, item.id);
  }
});
