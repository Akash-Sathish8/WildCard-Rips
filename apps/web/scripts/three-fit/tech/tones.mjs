import { listItems } from '../lib/items.mjs';
import { decode, quantile, alphaMask } from '../lib/image.mjs';
process.env.PATH += ':' + new URL('.', import.meta.url).pathname;
for (const i of await listItems(['tech'])) {
  if (!/game-controller|dualsense|xbox|fire-tv-stick-4k|deck|flip-7|echo-dot|homepod/.test(i.id)) continue;
  console.log(i.title, ...[i.photo, '../../out/' + i.id + '.png'].map(p => {
    const img = decode(p); const mask = alphaMask(img);
    const sample = Array.from(img.d).filter((_, j) => j % 4 === 1 && mask[j >> 2]);
    return [.05, .25, .5, .75, .95].map(q => quantile(sample, q));
  }));
}
