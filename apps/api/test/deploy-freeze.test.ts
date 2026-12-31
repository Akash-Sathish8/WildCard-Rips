/**
 * The deploy freeze (O5): tools/deploy/freeze.sh, the deploy guard (guard.sh) and the evening store
 * check (tools/stock-check/evening.sh), run for real with a throwaway HOME.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
/** Run the full guard against a clean, up-to-date checkout with passing CI. */
const guard = (home: string, env: Record<string, string> = {}) =>
  run('bash', ['-c', `
    set -euo pipefail
    git() {
      case "$3 $4" in
        'rev-parse --abbrev-ref') echo "$BRANCH" ;;
        'rev-parse HEAD'|'rev-parse origin/main') echo abc1234 ;;
        'status --porcelain'|'fetch -q') ;;
        *) exit 2 ;;
      esac
    }
    gh() { echo 'completed success test-url'; }
    source "${root}/tools/deploy/guard.sh"
    deploy_guard "${root}"
    echo GUARD_PASSED
  `], home, { BRANCH: 'main', ...env });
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
    // Skipping CI doesn't lift the freeze.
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

  it('still requires main when both emergency overrides are set', () => {
    const home = newHome();
    freeze(home, '4');
    const r = guard(home, { BRANCH: 'other', FREEZE_OVERRIDE: '1', SKIP_CI_CHECK: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain("Refusing to deploy: on 'other'");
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
});

const hasZsh = spawnSync('zsh', ['-c', 'true']).status === 0;
describe.skipIf(!hasZsh)('the evening store check', () => {
  const evening = join(root, 'tools/stock-check/evening.sh');
  function fixture() {
    const home = newHome();
    mkdirSync(join(home, 'Code/wildcard/rip-platform-stockcheck'), { recursive: true });
    // zsh reads this even for a non-interactive script. No network, browser or real notifications.
    writeFileSync(join(home, '.zshenv'), `
      git() { return "$GIT_RESULT" }
      osascript() { echo "$*" >> "$HOME/notices" }
      caffeinate() {
        echo "$*" >> "$HOME/uploads"
        if [[ "$OVERLAP" = yes ]]; then OVERLAP=no zsh "$EVENING" || true; fi
      }
    `);
    const check = (env = {}) => run('zsh', [evening], home, { GIT_RESULT: '0', OVERLAP: 'no', EVENING: evening, ...env });
    return { home, check, uploads: join(home, 'uploads'), notices: join(home, 'notices') };
  }

  it('uploads once through a deploy freeze, even if launchd wakes again', () => {
    const { home, check, uploads, notices } = fixture();
    freeze(home, '3');
    expect(check().code).toBe(0);
    expect(check().code).toBe(0);
    expect(readFileSync(notices, 'utf8')).toContain('already ran today');
    expect(readFileSync(uploads, 'utf8').trim().split('\n')).toEqual(['-d -i node tools/stock-check/check.mjs --upload apply']);
  });

  it('does not start a second upload while the first is running', () => {
    const { check, uploads } = fixture();
    expect(check({ OVERLAP: 'yes' }).code).toBe(0);
    expect(readFileSync(uploads, 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('notifies on a checkout failure and lets the operator retry', () => {
    const { check, uploads, notices } = fixture();
    expect(check({ GIT_RESULT: '7' }).code).toBe(7);
    expect(readFileSync(notices, 'utf8')).toContain('Wildcard store check');
    expect(check().code).toBe(0);
    expect(existsSync(uploads)).toBe(true);
  });

  it('install.sh refuses extra or empty arguments before it touches launchd', () => {
    const home = newHome();
    writeFileSync(join(home, '.zshenv'), 'launchctl() { echo "$*" >> "$HOME/launchctl" }');
    const install = (...args: string[]) => run('zsh', [join(root, 'tools/stock-check/install.sh'), ...args], home).code;
    for (const bad of [['remove', '16:05'], ['16:05', 'remove'], [''], ['', 'remove'], ['24:00'], ['later']]) expect(install(...bad)).toBe(1);
    expect(existsSync(join(home, 'launchctl'))).toBe(false);
    expect(install('remove')).toBe(0);
    expect(readFileSync(join(home, 'launchctl'), 'utf8')).toMatch(/^bootout /);
  });
});
