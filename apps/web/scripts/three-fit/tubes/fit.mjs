import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { isMainThread, parentPort } from 'node:worker_threads';
import { listItems } from '../lib/items.mjs';
import { pool } from '../lib/pool.mjs';
import { family, fitTube } from '../lib/tubes.mjs';
import { out, read } from './io.mjs';
if (!isMainThread)
  parentPort.on('message', job => {
    const item = fitTube(job, read(job.photo));
    const json = JSON.stringify(item);
    const build = !!item.parts.length && !item.flags.length;
    if (build)
      writeFileSync(out + item.id + '.json', json);
    parentPort.postMessage({ i: job.i, id: item.id, title: item.title, kind: item.tube, build, split: item.split, flags: item.flags, bytes: Buffer.byteLength(json), art: item.art.map(q => q.path.length) });
  });
else {
  if (!existsSync(process.env.THREE_CATALOG))
    throw Error('Local catalog required');
  mkdirSync(out, { recursive: true });
  const args = process.argv.slice(2).map(Number);
  const jobs = (await listItems(['makeup'])).map((a, i) => ({ ...a, i })).filter(a => family(a) && (!args.length || args.includes(a.i)));
  const result = await pool(new URL(import.meta.url), jobs);
  writeFileSync(out + 'jobs.json', JSON.stringify(result, null, 2));
  for (const j of result)
    console.log(j.i, j.kind, j.build ? 'draw' : j.flags.join('/') || 'split?', j.split.at / 40, j.split.confidence, j.bytes, j.art.join('/'));
  console.log(result.length, result.filter(j => j.build).length);
}
