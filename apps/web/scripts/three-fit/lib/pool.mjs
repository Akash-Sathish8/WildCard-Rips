/** Spreads jobs over at most four worker threads. */
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

export function pool(file, jobs) {
  const out = new Array(jobs.length);
  let next = 0;
  const run = () =>
    new Promise((done, fail) => {
      const w = new Worker(file);
      let mine = -1;
      const give = () => {
        if (next >= jobs.length) return void w.terminate().then(done);
        mine = next++;
        w.postMessage(jobs[mine]);
      };
      w.on('message', (m) => {
        out[mine] = m;
        give();
      });
      w.on('error', fail);
      give();
    });
  return Promise.all(Array.from({ length: Math.min(4, availableParallelism(), jobs.length) }, run)).then(() => out);
}
