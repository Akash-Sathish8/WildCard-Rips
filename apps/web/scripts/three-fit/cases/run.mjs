import { readFileSync, writeFileSync } from 'node:fs';
/* global window */
import { withStage } from './webgl.mjs';
import { apply, PAD } from '../lib/view.mjs';
import { compare } from '../lib/compare.mjs';
import { risks, verdict } from '../lib/verdict.mjs';
import { decode } from '../lib/image.mjs';
import { fitCase } from '../lib/cases.mjs';
import { cases } from './catalog.mjs';
import { photo, sheet } from './io.mjs';
const ids = process.argv.slice(2);
const all = [];
const rank = s => (1 - s.outline) * 10 + s.color / 15 + 1 - (s.label ?? 1);
await withStage(async page => {
  for (const p of cases) {
    const n = p.guess.id;
    if (ids.length && !ids.includes(String(n)))
      continue;
    const path = 'three-items-cases/' + p.id + '.json';
    const item = JSON.parse(readFileSync(path));
    const ref = apply(photo(p.photo), item.view, PAD);
    const entry = { embossed: item.tray?.relief?.some(Boolean), n, id: p.id, kind: item.kind, title: item.title };
    if (!item.tray && !item.jar) {
      all.push({ ...entry, verdict: 'photo', risk: item.flags, ref });
      continue;
    }
    const render = async item => {
      const got = await page.evaluate(async id => {
        const b = window.batch;
        const r = await b.render(id);
        if (r.front) {
          const model = b.stage.item;
          if (model.name === 'jar') {
            r.closed = b.view(-.32, .37);
          } else {
            model.act('stop', true);
            r.opened = b.view(-.33, .02);
            model.act('close', true);
            r.closed = b.view(-.30, .22);
          }
        }
        return r;
      }, p.id);
      if (!got.front) throw Error(item.title + ' ' + got.faults);
      const read = key => {
        const file = '../../out/' + (ids.length ? 'trial-' : 'frame-') + key + (['side', 'open'].includes(key) ? '.webp' : '.png');
        writeFileSync(file, Buffer.from(got[key], 'base64'));
        return file.endsWith('.png') ? decode(file) : photo(file);
      };
      const front = read('front'), side = read('side'), other = read(got.closed ? 'closed' : 'open');
      const opened = got.opened ? read('opened') : undefined;
      const s = compare(ref, front);
      const risk = [...risks(item, s, true), ...got.faults];
      const result = { ...entry, ...s, risk, verdict: verdict(s, risk) };
      return { ...result, ref, front, side, other, opened };
    };
    let final = await render(item);
    // In a dark, glossy tray the metal lip can outshine the powder
    // boundary. Compare wide and narrow edge searches under the same
    // camera and light. Only accept a strictly better colour fit if
    // silhouette, lettering and safety checks are at least as good.
    if (item.tray?.latch) {
      const fine = fitCase(photo(p.photo), p, { ...p.reading, fine: true });
      const url = '**/three-items-cases/' + p.id + '.json';
      await page.route(url, route => route.fulfill({ json: fine }));
      const alt = await render(fine);
      await page.unroute(url);
      if (!alt.risk.length && alt.outline >= final.outline && alt.color < final.color &&
        (alt.label ?? 1) >= (final.label ?? 1)) {
        final = alt;
        writeFileSync(path, JSON.stringify(fine));
      }
    }
    console.log(n, final.verdict, final.outline, final.color, final.label, final.missed, final.risk.join(','));
    all.push(final);
  }
});
if (ids.length) {
  const poses = all.filter(s => s.opened);
  if (poses.length) {
    const strip = sheet(1440, 440 * Math.ceil(poses.length / 3));
    poses.forEach((s, i) => strip.add(s.opened, i % 3 * 480, Math.floor(i / 3) * 440, 465, 435));
    strip.save('trialopen');
  }
}
const score = all.map(({ ref: _a, front: _b, side: _c, other: _d, opened: _e, ...s }) => s);
writeFileSync(ids.length ? '../../out/trial.json' : '../../out/_scores.json', JSON.stringify(score, null, 1));
console.log('passes', all.filter(s => s.verdict === 'pass').length, 'of', all.length);

function sheets(all, key, zoom) {
  for (let k = 0; k < all.length; k += 20) {
    const group = all.slice(k, k + 20), size = zoom ? 310 : 195;
    const s = sheet(size * 8, Math.ceil(group.length / 2) * size);
    group.forEach(({ ref, front, side, other }, i) => [ref, front, side, other].forEach((img, j) => {
      if (img)
        s.add(img, (i % 2 * 4 + j) * size, Math.floor(i / 2) * size, size - 5);
    }));
    s.save(key + (1 + k / 20));
  }
}
sheets(all, ids.length ? 'trial' : 'sheet', ids.length);
const candidates = all.filter(s => s.verdict === 'pass').sort((a, b) => rank(b) - rank(a));
if (!ids.length) {
  sheets(candidates, 'review', true);
  const opened = candidates.filter(s => s.opened);
  if (opened.length) {
    const mirrors = sheet(1440, 480 * Math.ceil(opened.length / 3));
    opened.forEach((s, i) => mirrors.add(s.opened, i % 3 * 480, Math.floor(i / 3) * 480, 470));
    mirrors.save('mirrors');
  }
  const pressed = all.filter(s => s.opened && s.embossed);
  if (pressed.length) {
    const details = sheet(1440, 480 * Math.ceil(pressed.length / 3));
    pressed.forEach((s, i) => details.add(s.opened, i % 3 * 480, Math.floor(i / 3) * 480, 470));
    details.save('relief');
  }
  writeFileSync('../../out/review-order.txt', candidates.map(s => s.n + ' ' + s.title).join('\n') + '\n');
}
