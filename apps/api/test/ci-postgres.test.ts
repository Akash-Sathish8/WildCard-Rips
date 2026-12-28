/** CI's Postgres (tools/ci/postgres.sh), run for real with a stand-in `docker` that refuses pulls. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Runs the script; the first `refused` pulls fail as a rate-limited registry does. */
function start(refused: number) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-postgres-'));
  dirs.push(dir);
  const calls = join(dir, 'calls');
  writeFileSync(calls, '');
  writeFileSync(
    join(dir, 'docker'),
    `#!/usr/bin/env bash
echo "$*" >> "${calls}"
if [ "$1" = pull ] && [ "$(grep -c '^pull' "${calls}")" -le ${refused} ]; then
  echo "Error response from daemon: error from registry: Data limit exceeded" >&2; exit 1
fi
`,
    { mode: 0o755 },
  );
  const r = spawnSync('bash', [join(root, 'tools/ci/postgres.sh')], { env: { PATH: `${dir}:${process.env.PATH}`, PULL_WAIT_SECONDS: '0' }, encoding: 'utf8' });
  const lines = readFileSync(calls, 'utf8').trim().split('\n');
  return { code: r.status, pulls: lines.filter((l) => l.startsWith('pull')).map((l) => l.split(' ').at(-1)!), ran: lines.find((l) => l.startsWith('run'))?.split(' ').at(-1) };
}

describe("CI's Postgres", () => {
  it('a registry that refuses the image: the next one is asked, and what it served is started', () => {
    const { code, pulls, ran } = start(1);
    expect(code).toBe(0);
    expect(new Set(pulls.map((p) => p.split('/')[0])).size).toBe(2);
    expect(ran).toBe(pulls[1]);
  });

  it('every registry refuses at first: they are all asked again', () => {
    const { code, pulls, ran } = start(4);
    expect(code).toBe(0);
    expect(pulls).toHaveLength(5);
    expect(ran).toBe(pulls[4]);
  });

  it('no registry ever serves it: the job fails, and nothing is started', () => {
    const { code, ran } = start(1000);
    expect(code).toBe(1);
    expect(ran).toBeUndefined();
  });
});
