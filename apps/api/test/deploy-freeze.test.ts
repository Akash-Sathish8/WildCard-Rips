/**
 * The deploy freeze (O5): tools/deploy/freeze.sh, the deploy guard (guard.sh) and the evening store
 * check (tools/stock-check/evening.sh), run for real with a throwaway HOME.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const freezeSh = join(root, 'tools/deploy/freeze.sh');
const homes: string[] = [];
afterEach(() => {
  for (const d of homes.splice(0)) rmSync(d, { recursive: true, force: true });
});

function newHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'freeze-'));
  homes.push(home);
  return home;
}
const freezeFile = (home: string) => join(home, '.config/wildcard/deploy-freeze');

function run(cmd: string, args: string[], home: string, env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, { env: { PATH: process.env.PATH!, HOME: home, ...env }, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const freeze = (home: string, ...args: string[]) => run('bash', [freezeSh, ...args], home);
/** deploy_guard with the branch checks skipped: only the freeze is left to refuse. */
const guard = (home: string, env: Record<string, string> = {}) =>
  run('bash', ['-c', `set -euo pipefail; source "${root}/tools/deploy/guard.sh"; deploy_guard "${root}"; echo GUARD_PASSED`], home, { DEPLOY_ANY_BRANCH: '1', ...env });
const isoIn = (ms: number) => `${new Date(Date.now() + ms).toISOString().slice(0, 19)}Z`;

describe('the deploy freeze', () => {
  it('freezes for so many hours, and deploys refuse until then, saying until when', () => {
    const home = newHome();
    expect(freeze(home, 'status').code).toBe(1);
    expect(guard(home).out).toMatch(/GUARD_PASSED/);

    const set = freeze(home, '2');
    expect(set.code).toBe(0);
    const until = readFileSync(freezeFile(home), 'utf8').trim();
    expect(until).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(Math.abs(Date.parse(until) - (Date.now() + 2 * 3600_000))).toBeLessThan(60_000);

    const status = freeze(home, 'status');
    expect(status).toMatchObject({ code: 0 });
    expect(status.out).toContain(`frozen until ${until}`);
    // DEPLOY_ANY_BRANCH (and SKIP_CI_CHECK) don't lift it.
    const refused = guard(home, { SKIP_CI_CHECK: '1' });
    expect(refused.code).toBe(1);
    expect(refused.out).toContain(`Refusing to deploy: Deploys are frozen until ${until}`);
    expect(refused.out).not.toMatch(/GUARD_PASSED/);

    // Half hours work; a new freeze replaces the old.
    expect(freeze(home, '0.5').code).toBe(0);
    expect(Math.abs(Date.parse(readFileSync(freezeFile(home), 'utf8').trim()) - (Date.now() + 1800_000))).toBeLessThan(60_000);

    expect(freeze(home, 'off').out).toMatch(/lifted/);
    expect(existsSync(freezeFile(home))).toBe(false);
    expect(guard(home).out).toMatch(/GUARD_PASSED/);
  });

  it('an expired freeze does nothing', () => {
    const home = newHome();
    mkdirSync(join(home, '.config/wildcard'), { recursive: true });
    writeFileSync(freezeFile(home), `${isoIn(-60_000)}\n`);
    expect(freeze(home, 'status')).toMatchObject({ code: 1, out: expect.stringMatching(/ended at/) });
    const r = guard(home);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/GUARD_PASSED/);
  });

  it('FREEZE_OVERRIDE=1 deploys anyway, loudly', () => {
    const home = newHome();
    freeze(home, '4');
    const r = guard(home, { FREEZE_OVERRIDE: '1' });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/DEPLOY FREEZE OVERRIDDEN \(FREEZE_OVERRIDE=1\): Deploys are frozen until/);
    expect(r.out).toMatch(/GUARD_PASSED/);
  });

  it('a freeze file that does not hold a time refuses (fails closed)', () => {
    const home = newHome();
    mkdirSync(join(home, '.config/wildcard'), { recursive: true });
    writeFileSync(freezeFile(home), 'tomorrow at noon\n');
    expect(freeze(home, 'status').code).toBe(2);
    const r = guard(home);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/Refusing to deploy: The deploy freeze file .* doesn't hold a UTC time/);
  });

  it('refuses nonsense hours', () => {
    const home = newHome();
    for (const bad of [[], ['0'], ['-1'], ['two'], ['200']]) expect(freeze(home, ...bad).code).toBe(64);
    expect(existsSync(freezeFile(home))).toBe(false);
  });

  const hasZsh = spawnSync('zsh', ['-c', 'true']).status === 0;
  it.skipIf(!hasZsh)('the evening store check skips while frozen, and runs when not', () => {
    const home = newHome();
    const evening = join(root, 'tools/stock-check/evening.sh');
    const log = () => {
      const dir = join(home, '.config/wildcard/stock-check/runs');
      return readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('');
    };
    freeze(home, '3');
    expect(run('zsh', [evening], home).code).toBe(0);
    expect(log()).toMatch(/skipped: Deploys are frozen until \S+Z/);
    expect(existsSync(join(home, '.config/wildcard/stock-check/last-run'))).toBe(false);

    // Not frozen: it goes on to its checkout (none in this HOME, so it stops there).
    freeze(home, 'off');
    const r = run('zsh', [evening], home);
    expect(r.code).not.toBe(0);
    expect(log()).toMatch(/rip-platform-stockcheck/);
  });
});
