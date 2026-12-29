import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { classify, fitTech } from '../lib/tech.mjs';
import { kindOf, generatorFor } from '../../../src/art/three/generators/tech/index';
import { Motion } from '../../../src/art/three/generators/tech/kit';

const folder = new URL('../../../three-items-tech/', import.meta.url);
const read = f => readFileSync(new URL(f, folder), 'utf8');
/** The items fitted by hand. One with a picture skin has pictures and shapes of its own that a browser reads. */
const fitted = readdirSync(folder).filter(f => /^tech-.*\.json$/.test(f)).filter(f => !JSON.parse(read(f)).skin);
/** One that got a picture skin since takes its mechanics with it. */
const has = variant => fitted.some(f => JSON.parse(read(f)).variant === variant);
const host = {
  reduced: false,
  changed() { },
  follow: () => (_dx, dy) => dy / 100,
};

describe('tech selection', () => {
  it('separates input peripherals and charging cases from laptops and headphones', () => {
    expect(classify('Magic Trackpad')).toBe('input');
    expect(classify('AirPods Max')).toBe('headphones');
    expect(classify('Wireless Earbuds')).toBe('earbuds');
  });
  it('keeps an asymmetric view whole and selects the photo', () => {
    const d = new Uint8Array(48 * 48 * 4);
    for (let y = 0; y < 48; y++) for (let x = 0; x <= y; x++) d[(48 * y + x) * 4 + 3] = 255;
    const f = fitTech({ id: 'example', title: 'Indoor camera' }, { w: 48, h: 48, d });
    expect(f.view.box).toEqual([0, 0, 48, 48]);
    expect(generatorFor(f)).toBeNull();
  });
  it('ships compact guesses and never builds a failed fit', () => {
    for (const f of fitted) {
      const json = read(f);
      expect(Buffer.byteLength(json)).toBeLessThanOrEqual(15000);
      expect(json).not.toContain('data:image');
      const item = JSON.parse(json);
      if (item.photo) {
        expect(kindOf(item)).toBeNull();
        expect(generatorFor(item)).toBeNull();
      } else {
        expect(item.depth.by).toBe('script');
        expect(item.guesses).toContain('back');
        expect(generatorFor(item)).toBeTypeOf('function');
      }
    }
  });
});

describe('touch', () => {
  it('follows a dragged point, releases softly and stays in range', () => {
    const part = new THREE.Group();
    const motion = new Motion(host, part, 'Tilt', t => { part.rotation.x = t; });
    const hit = { object: part, point: new THREE.Vector3(0, 1, 0) };
    const grab = motion.grab(hit);
    grab.move(null, 0, 70);
    for (let i = 0; i < 40; i++) motion.step(1 / 120);
    expect(motion.t).toBeCloseTo(0.7, 2);
    grab.end(false);
    for (let i = 0; i < 200; i++) {
      motion.step(1 / 120);
      expect(motion.t).toBeGreaterThanOrEqual(0);
      expect(motion.t).toBeLessThanOrEqual(1);
    }
    expect(motion.t).toBe(1);
    expect(motion.speed).toBe(0);
  });
  it('lets a short tap depress a spring key and then returns to rest', () => {
    const part = new THREE.Group();
    const key = new Motion(host, part, 'Press', () => { }, 30, true);
    key.grab({ object: part }).end(true);
    key.step(1 / 120);
    expect(key.t).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) key.step(1 / 120);
    expect(key.t).toBe(0);
    expect(key.speed).toBe(0);
  });
  it('closes and reopens a real earbud lid around its fixed hinge', () => {
    const file = fitted.find(f => JSON.parse(read(f)).model === 'buds');
    const item = generatorFor(JSON.parse(read(file)))({ ...host, reduced: true });
    const lid = item.group.children.find(o => o.isGroup);
    const pivot = lid.position.clone();
    const angle = lid.rotation.x;
    expect(angle).toBeLessThan(-Math.PI / 2);
    for (const expected of [0, angle]) {
      item.act(item.actions()[0].id, true);
      item.sync();
      expect(lid.rotation.x).toBeCloseTo(expected);
      expect(lid.position.equals(pivot)).toBe(true);
      expect(item.busy()).toBe(false);
    }
  });
});

describe('fitted camera and articulated models', () => {
  const instant = { ...host, reduced: true };
  const candidate = kind => {
    const json = fitted.map(f => JSON.parse(read(f))).find(i => i.variant === kind);
    // Exercise mechanics on rejected candidates without publishing them.
    const model = generatorFor({ ...json, photo: undefined })(instant);
    return model;
  };
  it('uses maker dimensions for separately visible phones and preserves raw symmetry', () => {
    const phones = fitted.map(f => JSON.parse(read(f))).filter(i => i.kind === 'phone');
    for (const f of phones) {
      const [w, h, d] = f.spec.mm;
      expect(f.spec.source).toMatch(/^https:\/\//);
      expect(f.width).toBeCloseTo(w / h, 3);
      expect(f.depth.value).toBeCloseTo(d / h, 3);
      expect(f.selection).toContain('rightmost');
      expect(Math.abs(f.camera.angles[1])).toBeGreaterThan(.5);
      expect(f.symmetry).toBeLessThan(1);
    }
  });
  it.skipIf(!has('woven'))('flexes the closed strap while its tracker stays fixed', () => {
    const item = candidate('woven');
    const band = item.group.getObjectByName('strap');
    const bounds = () => new THREE.Box3().setFromObject(band, true);
    const start = bounds();
    item.act(item.actions()[0].id, true); item.sync();
    const flex = bounds();
    expect(flex.min.z).toBeGreaterThan(start.min.z);
    expect(flex.max.z).toBeCloseTo(start.max.z, 4);
    item.act(item.actions()[0].id, true); item.sync();
    expect(bounds().min.z).toBeCloseTo(start.min.z);
  });
  it.skipIf(!has('blue'))('folds the two temples about different pins, in opposite directions', () => {
    const item = candidate('blue');
    const arms = item.group.getObjectsByProperty('name', 'temple');
    expect(arms.length).toBe(2);
    expect(arms[0].position.z).not.toBe(arms[1].position.z);
    item.act(item.actions()[0].id, true); item.sync();
    expect(arms[0].rotation.y).toBeLessThan(-1.5);
    expect(arms[1].rotation.y).toBeGreaterThan(1.5);
  });
  it.skipIf(!has('max'))('separates cup swivel from elastic band travel', () => {
    const item = candidate('max');
    const cups = item.group.getObjectsByProperty('name', 'swivel');
    const head = item.group.getObjectByName('headband');
    const actuate = part => { item.act(item.actions().find(a => a.label.includes(part)).id, true); item.sync(); };
    actuate('Swivel');
    expect(cups[0].rotation.y).toBeLessThan(-1);
    expect(cups[1].rotation.y).toBe(0);
    const y = head.position.y, x = cups[1].parent.position.x;
    actuate('Flex');
    expect(head.position.y).toBeLessThan(y);
    expect(cups[1].parent.position.x).toBeGreaterThan(x);
  });
});

describe('round three', () => {
  const records = fitted.map(f => JSON.parse(read(f)));
  const candidate = fit => generatorFor({ ...fit, photo: undefined })({ ...host, reduced: true });

  it('documents the measured tablet repairs independently of the model', () => {
    const tablets = records.filter(i => i.kind === 'tablet');
    for (const item of tablets) {
      expect(item.repair.box).toEqual(item.view.box);
      expect(item.repair.radius).toBeGreaterThan(0);
      expect(item.repair.filled).toBeGreaterThan(0);
      expect(item.ramps.length).toBe(item.art.length);
      expect(item.selection).toContain('rounded rectangle');
    }
  });

  it('fits an inner and outer curve independently for each spectacle frame', () => {
    const frames = records.filter(i => i.model === 'frames');
    expect(new Set(frames.map(f => JSON.stringify(f.trace.rim))).size).toBe(frames.length);
    for (const fit of frames) {
      expect(fit.trace.lens.length).toBeGreaterThan(12);
      const item = candidate(fit);
      const arms = item.group.getObjectsByProperty('name', 'temple');
      const pivots = arms.map(arm => arm.position.clone());
      item.act(item.actions()[0].id, true);
      item.sync();
      expect(arms.map(arm => arm.position)).toEqual(pivots);
      expect(arms[0].rotation.y * arms[1].rotation.y).toBeLessThan(0);
    }
  });

  it('uses distinct headset assemblies and independently movable cups', () => {
    const models = records.filter(i => i.model === 'phones' && i.variant !== 'max').map(candidate);
    const assemblies = models.map(item => {
      const swivel = item.group.getObjectsByProperty('name', 'swivel');
      const parts = [];
      swivel[0].traverse(o => { if (o.isMesh) parts.push(o.geometry.attributes.position.count); });
      const operate = word => {
        item.act(item.actions().find(a => a.label.includes(word)).id, true);
        item.sync();
      };
      const bounds = () => new THREE.Box3().setFromObject(item.group.getObjectByName('headband'), true);
      const before = bounds();
      operate('Swivel');
      expect(swivel[0].rotation.y).toBeLessThan(0);
      expect(swivel[1].rotation.y).toBe(0);
      operate('Flex');
      expect(bounds().max.x).toBeGreaterThan(before.max.x);
      operate('Flex');
      expect(bounds().min.x).toBeCloseTo(before.min.x);
      return parts.join(',');
    });
    expect(new Set(assemblies).size).toBe(models.length);
  });
});
