import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sha = '0123456789abcdef0123456789abcdef01234567';
const ready = JSON.stringify({ ok: true, releaseSha: sha });
const stale = JSON.stringify({ ok: true, releaseSha: sha.slice(0, -1) + '8' });

/** Exercise a copy of api.sh with no credentials, network, Docker or real delays. */
function deploy(responses: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'deploy-api-'));
  try {
    const deployDir = join(root, 'apps/api/deploy');
    mkdirSync(deployDir, { recursive: true });
    mkdirSync(join(root, 'tools/deploy'), { recursive: true });
    const script = join(root, 'tools/deploy/api.sh');
    copyFileSync(join(import.meta.dirname, '../../../tools/deploy/api.sh'), script);
    copyFileSync(join(import.meta.dirname, '../deploy/wrangler.jsonc'), join(deployDir, 'wrangler.jsonc'));
    writeFileSync(join(root, 'tools/deploy/guard.sh'), 'deploy_guard() { :; }\n');
    writeFileSync(join(root, 'responses'), responses.join('\n') + '\n');

    const result = spawnSync('bash', ['-c', `
      git() { [[ "$*" == 'rev-parse HEAD' ]] && echo "$SHA"; }
      docker() { [[ "$1" == info ]]; }
      pnpm() {
        [[ "$1 $2 $3 $4" == 'exec wrangler deploy --config' ]] || return 1
        jq -er '.containers[0].images.base | select(.dockerfile == "../../../Dockerfile") |
          "build " + .build_vars.RELEASE_SHA' "$5"
      }
      sleep() { :; }
      exec 3< "$HOME/responses"
      curl() {
        [[ "$*" == *"/health/ready"* ]] || return 1
        echo probe >&2
        read -r reply <&3 || return 28
        [[ "$reply" == timeout ]] && return 28
        printf '%s\\n' "$reply"
      }
      source "$0"
    `, script], {
      env: { PATH: process.env.PATH, HOME: root, SHA: sha },
      encoding: 'utf8',
      timeout: 10_000,
    });
    expect(readdirSync(deployDir)).toEqual(['wrangler.jsonc']);
    return result;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('the API deploy', () => {
  it('builds with the full SHA and waits through the swap for a healthy 200 from that image', () => {
    const result = deploy([
      '{"ok":true} 200',
      `${stale} 200`,
      'timeout',
      'unavailable 503',
      `${ready} 302`,
      `{"ok":false,"releaseSha":"${sha}"} 200`,
      `${ready} 200`,
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`build ${sha}`);
    expect(result.stdout).toContain(`ready at ${sha}`);
    expect(result.stderr.match(/probe/g)).toHaveLength(7);
  });

  it('fails with the expected commit when the old container keeps answering 200', () => {
    const result = deploy(Array(60).fill(`${stale} 200`));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`did not confirm releaseSha ${sha}`);
  });
});
