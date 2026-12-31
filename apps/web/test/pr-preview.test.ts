import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Run the workflow's poll up to the point where it would send the sign-in password.
const workflow = readFileSync(new URL('../../../.github/workflows/preview.yml', import.meta.url), 'utf8');
const poll = workflow.match(/^ +deadline=[\s\S]*?(?=^ +node --input-type=module)/m)?.[0];

function ready(probe: string) {
  if (!poll) throw new Error('Missing preview readiness check');
  return spawnSync('bash', ['-eo', 'pipefail', '-c', `
    # Make Bash's clock advance only on simulated sleeps.
    unset SECONDS
    SECONDS=0
    sleep() { SECONDS=$((SECONDS + $1)); }
    curl() {
      echo "$SECONDS $*" >&2
      ${probe}
    }
    ${poll}
  `], { encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, API: 'https://preview.invalid', IMAGE: 'new' } });
}

describe('PR preview readiness', () => {
  it('waits through a cold start and a healthy old image until this build and its database answer', () => {
    const result = ready(`
      case $SECONDS in
        0) return 28 ;;
        5) echo '{"ok":true,"previewBuild":"old"}' ;;
        10) echo '{"ok":false,"previewBuild":"new"}' ;;
        *) echo '{"ok":true,"previewBuild":"new"}' ;;
      esac
    `);
    expect(result.status).toBe(0);
    expect(result.stderr.trim().split('\n')).toHaveLength(4);
  });

  it('limits the last hanging request to the time left before the three-minute deadline', () => {
    const result = ready('return 28');
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('Preview image did not become ready');
    const probes = result.stderr.trim().split('\n');
    expect(probes[0]).toContain('--max-time 20 ');
    expect(probes.at(-1)).toBe('175 -fs --max-time 5 https://preview.invalid/health/ready');
  });
});
