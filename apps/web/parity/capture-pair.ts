/**
 * Capture iOS and web back to back, one state at a time, so time-dependent text ("8 minutes ago")
 * reads the same in both. Then diff. Use it for the final comparison run.
 *
 *   npx tsx parity/capture-pair.ts [stateId ...]      (all states when none given)
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { STATES } from './states';

const DIR = fileURLToPath(new URL('.', import.meta.url));
const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const states = ids.length ? ids : STATES.map((s) => s.id);
const run = (script: string, args: string[]) =>
  execFileSync('npx', ['tsx', `${DIR}${script}`, ...args], { stdio: 'inherit', cwd: fileURLToPath(new URL('..', import.meta.url)) });

for (const id of states) {
  run('capture-ios.ts', [id]);
  run('capture-web.ts', [id]);
}
try {
  run('diff.ts', ids);
} catch {
  process.exitCode = 1;
}
