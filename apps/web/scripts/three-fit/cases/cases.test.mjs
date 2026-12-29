import { strict as assert } from 'node:assert';
import { test } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { build, kindOf, screw } from '../../../src/art/three/generators/cases/index.ts';
import { volume } from '../../../src/art/three/generators/shape.ts';
function faults(group) {
  const list = [];
  group.traverse(m => {
    if (!m.isMesh)
      return;
    const g = m.geometry;
    if (!g.attributes.position.array.every(Number.isFinite))
      list.push('invalid ' + m.name);
    if (g.index && !['letters', ''].includes(m.name) && volume(g) <= 0)
      list.push('inside out ' + m.name);
  });
  return [...new Set(list)];
}

const dir = new URL('../../../three-items-cases/', import.meta.url);
const files = readdirSync(dir).filter(file => !file.startsWith('_') && file.endsWith('.json'));
const items = files.map(file => JSON.parse(readFileSync(new URL(file, dir))));
const host = { changed() { }, glance() { }, reduced: false, follow: (_path, t) => (_dx, dy) => Math.min(1, Math.max(0, t - dy / 100)) };
const wait = item => {
  for (let j = 0; j < 360 && item.busy(); j++) {
    item.step(1 / 120);
    item.sync();
    assert.ok(item.state().travel >= 0 && item.state().travel <= 1);
  }
  item.sync();
  assert.equal(item.busy(), false);
};

test('all descriptions fit the byte limit and record unseen surfaces', () => {
  assert.ok(files.length > 0);
  items.forEach((item, i) => {
    assert.ok(readFileSync(new URL(files[i], dir)).length <= 15000);
    assert.ok(item.guesses.includes('depth'));
    assert.ok(item.guesses.some(s => s.includes('back')));
    if (item.tray) {
      const { lid } = item.tray;
      assert.match(lid.face, /^#[0-9a-f]{6}$/);
      assert.ok(lid.stop > lid.angle);
      assert.equal(item.art.some(a => a.on === 'cap'), lid.lettering === 'traced');
      if (lid.lettering === 'plain') assert.ok(item.omissions.some(s => s.includes('plain lid')));
    }
    if (item.tray?.lid.angle === 0 && !item.tray.clear) {
      assert.ok(item.guesses.includes('plain pans, count and layout'));
      assert.ok(item.tray.pans.every(p => p[5] === '#ded8d0'));
    }
  });
});

test('the mount holds the cover, the tray turns the view, and the spring sleeps', () => {
  const fit = items.find(i => i.tray && i.tray.lid.angle > 0 && kindOf(i));
  const item = build(host, fit);
  const lid = item.group.getObjectByName('cover');
  const pivot = lid.position.clone();
  const grab = name => item.grab({ object: item.group.getObjectByName(name), point: new Vector3() });
  assert.equal(grab('powder'), null);
  grab('lid').end(true);
  wait(item);
  assert.ok(Math.abs(item.state().angle - fit.tray.lid.angle) < 1e-6);
  const hand = grab('enamel');
  hand.move(null, 0, -78);
  for (let i = 0; i < 50; i++)
    item.step(1 / 120);
  hand.end(false);
  wait(item);
  assert.equal(item.state().travel, 1);
  assert.ok(lid.position.equals(pivot));
  assert.ok(lid.rotation.x < -Math.PI / 2);
  assert.ok(lid.getObjectByName('mirror'));
});

test('screw follows its pitch, clears the neck before sliding and reseats', () => {
  const jarItem = items.find(i => i.jar);
  if (!jarItem) return;
  const item = build(host, jarItem);
  const lid = item.group.getObjectByName('cover');
  const seat = lid.position.y;
  const p = screw(.275, .73, seat);
  assert.ok(Math.abs(p.spin - Math.PI) < 1e-9 && p.y > seat);
  assert.equal(p.x, 0);
  for (let j = 0; j < 100; j++) {
    const q = screw(j / 100, .73, seat);
    if (q.x > 0 && q.x < .73)
      assert.ok(q.y > seat + .066);
  }
  item.act('open', true);
  wait(item);
  assert.ok(lid.position.x > .73);
  assert.equal(lid.position.y, 0);
  item.act('open', true);
  wait(item);
  assert.deepEqual(lid.position.toArray(), [0, seat, 0]);
});

test('reduced motion is immediate and rejects stay on photos', () => {
  const fit = items.find(i => i.tray && i.tray.lid.angle > 0 && kindOf(i));
  assert.equal(kindOf(fit), fit.kind);
  assert.equal(kindOf({ ...fit, review: undefined }), null);
  assert.equal(kindOf({ ...fit, review: 'photo' }), null);
  assert.equal(kindOf({ ...fit, flags: ['unreadable'] }), null);
  const item = build({ ...host, reduced: true }, fit);
  assert.equal(item.state().travel, 0);
  item.act('open', true);
  assert.ok(Math.abs(item.state().angle - fit.tray.lid.angle) < 1e-6);
  item.act('open', true);
  assert.equal(item.state().travel, 1);
  item.act('open', true);
  assert.equal(item.state().travel, 0);
  assert.equal(item.busy(), false);
});

test('accepted meshes have finite positions, outward winding and separate pans', () => {
  // Those with parts or solids of their own are assembled around a picture (assembly.ts, built.ts).
  for (const item of items.filter(i => kindOf(i) && (i.tray || i.jar) && !i.parts && !i.solids)) {
    const model = build(host, item);
    assert.deepEqual(faults(model.group), [], item.title);
    const pans = item.tray?.pans ?? [];
    for (const [i, [x, y, w, h]] of pans.entries()) {
      for (const [a, b, c, d] of pans.slice(i + 1)) {
        assert.ok(Math.abs(x - a) >= (w + c) / 2 || Math.abs(y - b) >= (h + d) / 2, item.title);
      }
    }
  }
});

test('tray lettering sits on the deck outside the wells', () => {
  for (const item of items.filter(i => kindOf(i) && i.tray)) {
    const t = item.tray, model = build(host, item);
    const k = (item.kind === 'compact' ? .79 : 1.23) / item.width;
    for (const part of model.group.children.filter(o => o.name === 'letters')) {
      const pos = part.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) / k, y = pos.getY(i) / k;
        assert.ok(y > t.inset && y < t.h - t.inset && Math.abs(x) < t.w / 2 - t.inset, item.title);
        for (const [a, b, w, h, r] of t.pans) {
          const dist = Math.hypot(Math.max(0, Math.abs(x - a) - w / 2 + r), Math.max(0, Math.abs(y - b) - h / 2 + r));
          assert.ok(dist >= r, item.title);
        }
      }
    }
  }
});

test('a twist drag releases the lid and the jar textures dispose with their materials', () => {
  const jar = items.find(i => i.jar && kindOf(i));
  if (!jar) return;
  const item = build({ ...host, reduced: true }, jar);
  const cap = item.group.getObjectByName('cap');
  const hand = item.grab({ object: cap, point: new Vector3() });
  hand.move(null, 52, 0);
  assert.ok(item.state().angle > 0 && item.state().angle < Math.PI * 2);
  hand.move(null, 184, 0);
  hand.end(false);
  assert.equal(item.state().travel, 1);
  const materials = new Set();
  const disposed = new Set();
  item.group.traverse(obj => {
    if (obj.material?.uniforms?.bands) materials.add(obj.material);
  });
  for (const material of materials) {
    for (const texture of material.uniforms.bands.value) {
      texture.addEventListener('dispose', () => disposed.add(texture));
    }
    material.dispose();
  }
  assert.equal(disposed.size, 3);
});

/** What of the opening lid is inside the case, by name. In front of its front wall nothing can cut into it. */
function cuts(item, stop) {
  const cover = item.group.getObjectByName('cover');
  const top = cover.position.y - cover.position.z;
  item.group.updateMatrixWorld(true);
  const front = new Box3().setFromObject(item.group.getObjectByName('base'), true).min.y;
  const point = new Vector3(), found = new Set();
  for (let step = 0; step <= 48; step++) {
    cover.rotation.x = -stop * step / 48;
    cover.updateMatrixWorld(true);
    cover.traverse(o => {
      if (!o.isMesh) return;
      const positions = o.geometry.attributes.position;
      for (let j = 0; j < positions.count; j++) {
        point.fromBufferAttribute(positions, j).applyMatrix4(o.matrixWorld);
        if (point.y <= top && point.y > front + 1e-6 && point.z <= 0) found.add(o.name);
      }
    });
  }
  return [...found];
}

test('the mirror and cover clear the deck throughout hinge travel', () => {
  for (const fit of items.filter(i => i.tray && kindOf(i))) assert.deepEqual(cuts(build(host, fit), fit.tray.lid.stop), [], fit.title);
});

test('a tongue may hang in front of the case, not reach into it', () => {
  const fit = structuredClone(items.find(i => i.tray && kindOf(i) && !i.tray.clear && !i.tray.lip && !i.skin));
  fit.tray.lip = [445, 319];
  const item = build(host, fit);
  assert.deepEqual(cuts(item, fit.tray.lid.stop), []);
  // The same tongue, a hair further back than its own thickness: now it stands in the front wall.
  item.group.getObjectByName('tongue').geometry.translate(0, .014, 0);
  assert.deepEqual(cuts(item, fit.tray.lid.stop), ['tongue']);
});

test('the faceted cap has outward winding after splitting normals', () => {
  for (const fit of items.filter(i => i.jar)) {
    const cap = build(host, fit).group.getObjectByName('cap');
    const geometry = cap.geometry.clone();
    if (!geometry.index)
      geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i));
    assert.ok(volume(geometry) > 0);
    geometry.dispose();
  }
});
