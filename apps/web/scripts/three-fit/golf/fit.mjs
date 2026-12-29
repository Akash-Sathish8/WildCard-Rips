import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { isMainThread, parentPort } from 'node:worker_threads';
import { listItems } from '../lib/items.mjs';
import { decode } from '../lib/image.mjs';
import { pool } from '../lib/pool.mjs';
import { fitGolf } from '../lib/golf.mjs';

if (!existsSync(process.env.THREE_CATALOG)) throw Error('Local THREE_CATALOG required');
process.env.PATH += ':' + new URL('.', import.meta.url).pathname;
const dir = new URL('../../../three-items-golf/', import.meta.url).pathname;
if (!isMainThread) {
  parentPort.on('message', entry => {
    const item = fitGolf(entry, decode(entry.photo));
    const json = JSON.stringify(item);
    const bytes = Buffer.byteLength(json);
    if (bytes > 15000) throw Error(entry.id + ' too large');
    writeFileSync(dir + item.id + '.json', json);
    parentPort.postMessage({ id: item.id, kind: item.kind, shape: item.model?.shape, bytes, symmetry: item.symmetry, width: item.model?.camera?.width, depth: item.model?.camera?.depth });
  });
} else {
  mkdirSync(dir, { recursive: true });
  const args = process.argv.slice(2).map(Number);
  const entries = await listItems(['golf']);
  const all = await pool(new URL(import.meta.url), entries.filter((_, i) => !args.length || args.includes(i)));
  console.table(all.filter(i => i.shape));
  console.log(all.length, 'items');
}
