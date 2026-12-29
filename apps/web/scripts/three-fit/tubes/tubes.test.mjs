import { upright, separate } from './open.mjs';
import { presented } from '../../../src/art/three/generators/tubes/open';
import { describe, expect, it } from 'vitest';
import { Group } from 'three';
import { family, fitTube } from '../lib/tubes.mjs';
import { motion, pose, Slide } from '../../../src/art/three/generators/tubes/motion';
const record = (title, Type) => ({ title, category: 'makeup', facts: { Type } });
const spec = { height: 1, seat: .6, clear: .52, beside: .3, wand: .42, screw: true, press: 0, extension: 0 };
describe('cosmetic packaging', () => {
  it('leaves cases and sets out of the loose lip products', () => {
    expect(family(record('Lipstick Trio', 'Lipstick'))).toBe('set');
    expect(family(record('Pressed Powder', 'Powder'))).toBeNull();
    expect(family(record('Bronzer Stick', 'Bronzer'))).toBe('stick');
    expect(family(record('Matte Liquid Lipstick', 'Lipstick'))).toBe('gloss');
  });
  it('recovers a shallow joint and refuses a featureless cylinder', () => {
    const w = 52, h = 300;
    const d = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++)
      d.set([180, 100, 70, 255], i * 4);
    const fit = () => fitTube(record('Volumizing Mascara', 'Mascara'), { d, w, h });
    expect(fit().parts).toHaveLength(0);
    for (let i = 115 * w; i < 116 * w; i++)
      d.set([130, 75, 40, 255], i * 4);
    const got = fit();
    expect(got.parts).toHaveLength(2);
    expect(Math.abs(got.split.at / 4000 - 185 / 300)).toBeLessThan(.01);
    expect(got.parts[0].outline[0]).toBe(got.parts[1].outline.at(-2));
  });
  it('unscrews on axis before moving beside the neck', () => {
    expect(pose(.12, spec).turn).toBeGreaterThan(0);
    for (let i = 0; i <= 200; i++) {
      const p = pose(i / 200, spec);
      if (p.x > 0 && p.x < spec.beside)
        expect(p.y).toBeGreaterThan(spec.wand + .06);
    }
  });
  it('sleeps after a soft stop', () => {
    const slide = new Slide();
    slide.settle(1, false);
    slide.step(1 / 120);
    expect(slide.position).toBeLessThan(.1);
    for (let i = 0; i < 200; i++)
      slide.step(1 / 120);
    expect(slide.position).toBe(1);
    expect(slide.busy()).toBe(false);
  });
  it('retracts the bullet before the cap returns', () => {
    const cap = new Group(), base = new Group(), tip = new Group();
    const joint = motion({ changed() { }, follow: () => () => 1 }, { ...spec, screw: false, wand: 0, extension: .2 }, cap, base, tip);
    const tap = object => joint.grab({ object }).end(true);
    const step = () => { joint.step(1 / 120); joint.sync(); };
    tap(cap);
    for (let i = 0; i < 220; i++)
      step();
    tap(base);
    for (let i = 0; i < 220; i++)
      step();
    expect(tip.position.y).toBe(.2);
    tap(cap);
    for (let i = 0; i < 450; i++) {
      step();
      if (tip.position.y > 0)
        expect(cap.position.x).toBe(spec.beside);
    }
    expect(joint.busy()).toBe(false);
    expect(cap.position.length()).toBe(0);
  });
});
describe('touch controls', () => {
  const host = { changed() { }, follow: () => (_dx, dy) => -dy / 100 };
  it('lets the stage turn a pencil by the barrel and pulls its cap without spinning', () => {
    const cap = new Group(), base = new Group();
    const joint = motion({ ...host, reduced: true }, { ...spec, wand: 0, screw: false }, cap, base, new Group());
    expect(joint.grab({ object: base })).toBeNull();
    const drag = joint.grab({ object: cap });
    drag.move(null, 3, -30);
    expect(joint.state().open).toBeCloseTo(.3);
    drag.end(false);
    joint.sync();
    expect(cap.rotation.y).toBe(0);
    expect(cap.position.x).toBe(spec.beside);
    expect(joint.busy()).toBe(false);
  });
  it('returns a tapped actuator to rest without detaching it', () => {
    const head = new Group();
    const joint = motion(host, { ...spec, exposed: true, press: .02 }, head, new Group(), new Group());
    joint.grab({ object: head }).end(true);
    let low = 0;
    for (let i = 0; i < 300; i++) {
      joint.step(1 / 120);
      joint.sync();
      low = Math.min(low, head.position.y);
      expect(head.position.x).toBe(0);
    }
    expect(low).toBeLessThan(-.018);
    expect(head.position.y).toBeCloseTo(0);
    expect(joint.busy()).toBe(false);
  });
  it('cancels a tiny wand drag without leaving the stage awake', () => {
    const cap = new Group();
    const joint = motion(host, spec, cap, new Group(), new Group());
    const grab = joint.grab({ object: cap });
    grab.move(null, 1, -6);
    grab.end(false);
    for (let i = 0; i < 240; i++)
      joint.step(1 / 120);
    expect(joint.state().open).toBe(0);
    expect(joint.busy()).toBe(false);
  });
});
it('keeps a bottom pump covered until its lid is out of the way', () => {
  const cap = new Group(), base = new Group(), tip = new Group();
  const host = { reduced: true, changed() { }, follow: () => () => 1 };
  const joint = motion(host, { ...spec, screw: false, bottom: true, wand: 0, press: .01 }, cap, base, tip);
  expect(joint.grab({ object: tip })).toBeNull();
  joint.grab({ object: cap }).end(true);
  joint.sync();
  expect(cap.position.x).toBe(spec.beside);
  const push = joint.grab({ object: tip });
  joint.sync();
  expect(tip.position.y).toBeCloseTo(.01);
  push.end(false);
  joint.sync();
  expect(tip.position.y).toBeCloseTo(0);
  expect(joint.busy()).toBe(false);
});
describe('open product photos', () => {
  it('finds both axes and restores the diagonal piece at its original base', () => {
    const w = 300, h = 350, d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const s = (x - 25) * .6 + (240 - y) * .8;
        const across = (x - 25) * .8 - (240 - y) * .6;
        if ((x >= 201 && x < 271 && y > 75 && y < 332) || (s > 0 && s < 207 && Math.abs(across) < 11))
          d[(y * w + x) * 4 + 3] = 255;
      }
    const pair = separate({ w, h, d }, 'dropper').map(upright);
    expect(pair).toHaveLength(2);
    expect(pair[0].angle).toBeCloseTo(0);
    expect(pair[1].angle).toBeCloseTo(Math.atan(.75), 2);
    expect(Math.abs(pair[1].x - 25)).toBeLessThan(2);
    expect(Math.abs(pair[1].y - 110)).toBeLessThan(2);
  });
  it('restores a brush-up wand after unscrewing and clearing the bottle', () => {
    const host = { changed() { }, follow: () => () => 1 };
    const group = new Group(), barrel = new Group(), cap = new Group(), tip = new Group();
    group.add(barrel, cap, tip);
    const item = { tube: 'gloss', split: { bottom: false, at: 2200 }, parts: [{ kind: 'body' }, { kind: 'cap' }] };
    const layout = { body: { x: -450, y: 0, angle: 0 }, cap: { x: 450, y: 0, angle: 0 }, flip: true, handle: 1100 };
    const row = (y, a) => ({ y, a, b: a, c: 0, rx: a, rz: a });
    const body = [row(0, 280), row(.54, 280), row(.55, 125), row(.63, 125)];
    const wand = [row(0, 270), row(.27, 270), row(.275, 230), row(.278, 46), row(.745, 46)];
    for (const p of [...body, ...wand])
      p.a = p.b = p.rx = p.rz = p.a / 4000;
    const model = presented(host, item, layout, 1 / 4000, body, wand, () => { }, group, barrel, cap, tip);
    const start = cap.position.clone();
    for (const goal of [0, 1]) {
      model.grab({ object: cap }).end(true);
      for (let i = 0; i < 500 && model.busy(); i++) {
        model.step(1 / 120);
        model.sync();
        if (Math.abs(cap.position.x) < .1)
          expect(cap.position.y).toBeGreaterThan(1.09);
      }
      expect(model.busy()).toBe(false);
      expect(model.state().open).toBe(goal);
      if (!goal) {
        expect(cap.position.x).toBeCloseTo(barrel.position.x);
        expect(cap.rotation.x).toBeCloseTo(Math.PI);
      }
    }
    expect(cap.position.distanceTo(start)).toBeLessThan(1e-6);
  });
});

it('fits the exposed color of a sharpened pencil and records its missing cap', () => {
  const w = 25, h = 330, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const radius = Math.min(11, 1 + Math.floor(y / 4));
    const rgb = y < 19 ? [174, 56, 76] : [32, 32, 32];
    for (let x = 12 - radius; x <= 12 + radius; x++) d.set([...rgb, 255], (y * w + x) * 4);
  }
  const item = fitTube(record('Lip liner', 'Lip Liner'), { w, h, d });
  expect(item.shadeSource).toBe('tip');
  expect(item.guesses.shade).toBe('#ae384c');
  expect(item.open.cap).toBeNull();
  expect(item.guesses.cap).toContain('unseen');
  expect(item.view.box).toEqual([0, 0, w, h]);
});
