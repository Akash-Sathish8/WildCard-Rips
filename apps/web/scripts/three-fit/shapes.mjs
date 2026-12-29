/** Stage relief candidates from existing fits. Review renders before copying any candidates back.
 * node scripts/three-fit/shapes.mjs <directory> [--outline] <ids...>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { alphaMask, decode } from './lib/image.mjs';
import { HERE, OUT, PHOTOS } from './lib/items.mjs';
import { directOutline, fitPerfume, sculpt } from './lib/perfume.mjs';
import { apply, findView, PAD, walletRoll } from './lib/view.mjs';
import { fitWallet, walletDetails } from './lib/wallet.mjs';

const [dir, ...args] = process.argv.slice(2);
const direct = args[0] === '--outline';
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const answers = read(HERE + 'model-answers.json');
mkdirSync(dir, { recursive: true });
for (const id of args.slice(+direct)) {
  const item = read(OUT + id + '.json');
  const raw = decode(join(PHOTOS, id + '.webp'));
  const img = apply(raw, item.view, PAD);
  if (item.wallet) {
    const w = item.wallet;
    if (item.flags.length === 1 && item.flags.includes('angled photo') && Math.abs(walletRoll(alphaMask(raw), raw.w, raw.h)) > 8) {
      const { view, flags } = findView(raw, true);
      if (Math.abs(view.turn) <= 8 || flags.length) continue;
      const got = fitWallet(apply(raw, view, PAD), item.title);
      Object.assign(item, got, { view, flags, wallet: { ...w, stitching: got.wallet.stitching } });
    } else {
      const type = w.type.value;
      walletDetails(item, img);
      const long = type === 'long or zip' && w.fold.value !== 'none' && (item.width < 3400 || item.width > 6200);
      if (!w.zip && type === w.type.value && !long && !['money clip', 'trifold'].includes(type)) continue;
    }
    item.guess = 'back, thickness and pockets';
  } else {
    const seam = item.parts.length === 1;
    if (item.parts.some((p) => p.relief || p.ornament)) continue;
    if (seam) {
      const got = fitPerfume(img);
      if (got.parts.length < 2 || !answers[id]?.cap) continue;
      Object.assign(item, { parts: got.parts, split: got.split });
      item.parts[0].material = { value: answers[id].cap, by: 'model', confidence: answers[id].sure ? 0.75 : 0.5 };
    }
    if (direct) directOutline(item, img);
    sculpt(item, img);
    if (item.footprint.value === 'other' || (!direct && !seam && !item.parts.some((p) => p.relief || p.ornament))) continue;
    item.guess = 'back, depth and interior';
  }
  const text = JSON.stringify(item);
  if (Buffer.byteLength(text) <= 15000) writeFileSync(join(dir, id + '.json'), text);
}
