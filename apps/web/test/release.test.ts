import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Exercise the actual shell blocks with no credentials, checkout or network.
const workflow = readFileSync(new URL('../../../.github/workflows/release.yml', import.meta.url), 'utf8');
function step(name: string) {
  const block = workflow.split(`      - name: ${name}\n`)[1]?.split('\n      - ')[0];
  if (!block) throw new Error(`Missing release step ${name}`);
  return block;
}

function run(name: string, stubs: string, env: Record<string, string> = {}) {
  const body = step(name).split(/ {8}run: (?:&guard )?\|\n/)[1];
  if (!body) throw new Error(`Missing shell block for ${name}`);
  return spawnSync('bash', ['-eo', 'pipefail', '-c', stubs + '\n' + body], {
    cwd: new URL('../../../', import.meta.url),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, GITHUB_SHA: 'abc', GITHUB_REPOSITORY: 'owner/repo', GITHUB_ENV: '/dev/null', ...env },
  });
}

describe('release', () => {
  it('records the checked image, revision, migration target and secret owners together', () => {
    const load = (sha: string) => run('Load the image tested by CI', `
      GITHUB_STEP_SUMMARY=$(mktemp)
      trap 'cat "$GITHUB_STEP_SUMMARY"; rm -f "$GITHUB_STEP_SUMMARY"' EXIT
      gh() { :; }
      docker() {
        if [[ $1 == inspect ]]; then
          echo '[{"Id":"sha256:fixture","Config":{"Env":["RELEASE_SHA=${sha}","OTHER=private"]}}]'
        fi
      }
    `, { CI_RUN: '7' });
    const result = load('abc');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Revision abc (CI run 7)');
    expect(result.stdout).toContain('sha256:fixture');
    expect(result.stdout).toMatch(/Migration target \d+_\w+/);
    expect(result.stdout).toContain('release owner in GitHub production');
    expect(result.stdout).toContain('wildcard-api owner in Cloudflare');
    expect(result.stdout).not.toContain('private');
    expect(load('old').status).not.toBe(0);
  });

  it('limits production to main and keeps rehearsal from publishing', () => {
    expect(workflow).toContain("  release:\n    if: github.ref == 'refs/heads/main'\n    environment: production\n");
    for (const name of ['Upload the tested image and pin its registry digest', 'Deploy API', 'Deploy web', 'Deploy redirect']) {
      expect(step(name).split('\n'), name).toContain('        if: inputs.publish');
    }
  });

  it('adds the live assets to the fresh build before sign-in and stops if they cannot be kept', () => {
    expect(workflow).toMatch(/skip_keep_previous:\n +description: [^\n]+\n +type: boolean\n +default: false/);
    expect(step('Build the site')).toContain("SKIP_KEEP_PREVIOUS: ${{ inputs.skip_keep_previous && '1' || '0' }}");
    const result = run('Build the site', `
      pnpm() { echo "$*"; }
      node() { echo "$*"; return 1; }
    `);
    expect(result.stdout.trim().split('\n')).toEqual(['--filter @rip/web three:assets check', '--filter @rip/web build', 'apps/web/scripts/deploy-assets.mjs']);
    expect(result.status).toBe(1);
    expect(workflow.indexOf('Sign in through this build')).toBeGreaterThan(workflow.indexOf('Build the site'));
  });

  it('recovers even when an earlier failure skips live sign-in', () => {
    expect(step('Restore the previous web and redirect versions')).toContain(`        if: >-
          always() && steps.before.outcome == 'success' &&
          steps.web.outcome != '' && steps.web.outcome != 'skipped' &&
          steps.live.outcome != 'success'
`);
  });

  it('only downloads assets from a confirmed private repository', () => {
    const fetchStore = (metadata: string) => run('Fetch the store for this manifest', `
      gh() {
        case "$1 $2" in
          'api repos/owner/assets') echo "$METADATA" ;;
          'release download') echo download; exit 0 ;;
          *) return 1 ;;
        esac
      }
      sha256sum() { echo fixture; }
    `, { THREE_REPOSITORY: 'owner/assets', METADATA: metadata });
    for (const metadata of ['{"private":false}', '{}', '']) {
      const result = fetchStore(metadata);
      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain('download');
    }
    expect(fetchStore('{"private":true}').stdout).toContain('download');
  });

  it('names every missing setting before checkout', () => {
    const result = run('Require production settings', '', { SIGNIN_PASSWORD: 'true' });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('PRODUCTION_CLOUDFLARE_API_TOKEN VITE_MAPKIT_TOKEN SIGNIN_LOGINS THREE_READ_TOKEN THREE_REPOSITORY');
    expect(result.stdout).not.toContain('SIGNIN_PASSWORD');
  });

  const success = { id: 7, head_repository: { full_name: 'owner/repo' }, head_sha: 'abc', head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success' };
  function guard(change: object, tip = 'abc', runId = '7') {
    return run('Require successful main push CI on the current tip', `
      gh() {
        case "$2" in
          */actions/workflows/ci.yml/runs*) echo "$RUNS" ;;
          */git/ref/heads/main) echo "$TIP" ;;
          *) return 1 ;;
        esac
      }`, { RUNS: JSON.stringify({ workflow_runs: [{ ...success, ...change }] }), TIP: tip, CI_RUN: runId });
  }

  it('requires the same successful main push until the web deploy starts', () => {
    expect(guard({}).status).toBe(0);
    for (const change of [{ event: 'pull_request' }, { head_branch: 'other' }, { head_sha: 'old' }, { status: 'queued' }, { conclusion: 'failure' }, { head_repository: null }]) {
      expect(guard(change).status).toBe(1);
    }
    expect(guard({}, 'new').status).toBe(1);
    expect(guard({}, 'abc', '6').status).toBe(1);
    for (const target of ['uploading', 'API', 'web']) expect(step(`Recheck before ${target}`)).toContain('run: *guard');
    expect(workflow.split('      - name: Deploy web\n')[1]).not.toContain('run: *guard');
  });

  it('refuses to deploy over an ambiguous web version', () => {
    const before = (percentage: number) => run('Record the two versions to restore', `
      pnpm() { echo '{"versions":[{"percentage":${percentage},"version_id":"00000000-1111-2222-3333-444444444444"}]}'; }
    `, { GITHUB_OUTPUT: '/dev/null', GITHUB_STEP_SUMMARY: '/dev/null' });
    expect(before(100).status).toBe(0);
    expect(before(50).status).toBeGreaterThan(0);
  });

  it('requires a live page and checks assets before headers', () => {
    const live = (fail: string) => run('Check the live site, assets and headers', `
      sleep() { :; }
      curl() { if [[ $FAIL == up ]]; then echo 503; else echo 200; fi; }
      node() { echo "$1"; if [[ $1 == *"$FAIL"* ]]; then return 1; fi; }
    `, { FAIL: fail });
    expect(live('none').status).toBe(0);
    expect(live('up').status).toBe(1);
    expect(live('assets').status).toBe(1);
    expect(live('assets').stdout).not.toContain('headers');
    expect(live('headers').status).toBe(1);
  });

  it('restores the two specific versions even if the first restore fails', () => {
    const restore = (redirect: string) => run('Restore the previous web and redirect versions', `
      pnpm() { echo "$*"; [[ $4 == old-redirect ]]; }
    `, { WEB: 'old-web', REDIRECT: 'old-redirect', REDIRECT_RESULT: redirect });
    for (const state of ['success', 'failure']) {
      const result = restore(state);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('wrangler rollback old-web -y');
      expect(result.stdout).toContain('wrangler rollback old-redirect --cwd redirect');
    }
    expect(restore('skipped').stdout).not.toContain('old-redirect');
    expect(workflow.match(/wrangler rollback/g)).toHaveLength(2);
  });

  it('refuses readiness from the previous image', () => {
    const ready = (sha: string, code = 200) => run('Require this image to answer from production', `
      sleep() { :; }
      curl() { echo '{"ok":true,"releaseSha":"${sha}"}'; echo ${code}; }
    `);
    expect(ready('abc').status).toBe(0);
    expect(ready('old').status).toBe(1);
    expect(ready('abc', 302).status).toBe(1);
  });
});
