/**
 * tools/deploy/web.sh, run for real with wrangler, curl, node and the checks stubbed: once the new
 * version is live, any check that fails puts the version before back up. Before 2026-12-16 only
 * the sign-in check did; a failed redirect deploy, a site that never answered 200 or the wrong
 * security headers left the new version live and the script just stopped.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const webSh = fileURLToPath(new URL('../../../tools/deploy/web.sh', import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Fail = 'overlap' | 'none' | 'redirect' | 'up' | 'assets' | 'headers' | 'signin';

function deploy(fail: Fail, skip = '0') {
  const root = mkdtempSync(join(tmpdir(), 'web-sh-'));
  dirs.push(root);
  const log = join(root, 'calls.log');
  const file = (path: string, text: string, exec = false) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
    if (exec) chmodSync(join(root, path), 0o755);
  };
  mkdirSync(join(root, 'tools/deploy'), { recursive: true });
  copyFileSync(webSh, join(root, 'tools/deploy/web.sh'));
  file('tools/deploy/guard.sh', 'deploy_guard() { :; }\n');
  file(
    'tools/deploy/signin-check.sh',
    'signin_check_build() { echo signin-build >> "$CALLS"; }\nsignin_check_live() { echo signin-live >> "$CALLS"; [ "$FAIL" != signin ]; }\n',
  );
  mkdirSync(join(root, 'apps/web/deploy/redirect'), { recursive: true });
  file('home/.config/wildcard/prod.env', 'VITE_MAPKIT_TOKEN=test\n');
  const stub = (name: string, body: string) => file(`bin/${name}`, `#!/bin/bash\n${body}\n`, true);
  stub('pnpm', 'echo "pnpm $(basename "$PWD") $*" >> "$CALLS"; [[ "$*" == *rollback* && -c /dev/stdin ]] && echo "rollback cannot prompt" >> "$CALLS"; [ "$FAIL" = redirect ] && [ "$(basename "$PWD")" = redirect ] && exit 1; exit 0');
  stub('curl', '[ "$FAIL" = up ] && echo 503 || echo 200');
  stub('node', '[[ "$1" == *deploy-assets* ]] && echo "keep-skip=$SKIP_KEEP_PREVIOUS" >> "$CALLS"; echo "node $*" >> "$CALLS"; [ "$FAIL" = overlap ] && [[ "$1" == *deploy-assets* ]] && exit 1; [ "$FAIL" = headers ] && [[ "$1" == *live-headers* ]] && exit 1; [ "$FAIL" = assets ] && [[ "$1" == *live-assets* ]] && exit 1; exit 0');
  stub('git', 'echo abc1234');
  stub('sleep', ':');
  const { status, stderr } = spawnSync('bash', [join(root, 'tools/deploy/web.sh')], {
    env: { PATH: `${join(root, 'bin')}:/usr/bin:/bin`, HOME: join(root, 'home'), CALLS: log, FAIL: fail, SKIP_KEEP_PREVIOUS: skip },
    encoding: 'utf8',
  });
  return { code: status, stderr, log: readFileSync(log, 'utf8') };
}

describe('the web deploy', () => {
  it('stops before deploying if the previous files could not be kept', () => {
    const { code, log } = deploy('overlap');
    expect(code).toBe(1);
    expect(log).toContain('keep-skip=0');
    expect(log).not.toContain('wrangler');
  });

  it('passes the emergency switch to asset preparation and still checks sign-in twice', () => {
    const { code, log, stderr } = deploy('none', '1');
    expect(code).toBe(0);
    expect(log).toContain('keep-skip=1');
    expect(log).toContain('signin-build');
    expect(log).toContain('signin-live');
    expect(stderr).toMatch(/WARNING: SKIP_KEEP_PREVIOUS=1.*Open tabs/);
  });

  it('leaves a deploy that passes every check live', () => {
    const { code, log, stderr } = deploy('none');
    expect(stderr).not.toContain('SKIP_KEEP_PREVIOUS');
    expect(code).toBe(0);
    expect(log.indexOf('deploy-assets.mjs')).toBeGreaterThan(log.indexOf('@rip/web build'));
    expect(log.indexOf('signin-build')).toBeGreaterThan(log.indexOf('deploy-assets.mjs'));
    expect(log.indexOf('pnpm deploy exec wrangler deploy')).toBeGreaterThan(log.indexOf('signin-build'));
    expect(log).toContain('pnpm redirect exec wrangler deploy');
    expect(log).not.toContain('rollback');
    // The whole build is checked as served before anyone signs in on it.
    expect(log.indexOf('live-assets.mjs')).toBeGreaterThan(-1);
    expect(log.indexOf('live-assets.mjs')).toBeLessThan(log.indexOf('signin-live'));
  });

  it.each(['redirect', 'up', 'assets', 'headers', 'signin'] as const)('rolls back when the %s check fails after the deploy', (fail) => {
    const { code, log } = deploy(fail);
    expect(code).toBe(1);
    expect(log).toContain('pnpm deploy exec wrangler rollback -y');
    expect(log).toContain('rollback cannot prompt');
    // And checks that people can sign in on the version put back.
    expect(log.split('\n').filter((l) => l === 'signin-live').length).toBeGreaterThanOrEqual(1);
  });
});
