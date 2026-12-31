import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');

// Exact pack-weight snapshots depend on Node 22's floating-point solver behavior (Node 24+ differs
// by 1 unit on exact-weight tests), so every Node version declaration in the repo must stay in sync.
describe('Node version alignment', () => {
  const nodeVersion = readFileSync(join(root, '.node-version'), 'utf8').trim();

  it('pins .node-version, root engines.node, .npmrc, and workspace package.json files together', () => {
    const verMatch = /^(\d+)\.(\d+)\.(\d+)$/.exec(nodeVersion);
    expect(verMatch, '.node-version must be MAJOR.MINOR.PATCH').not.toBeNull();
    const major = Number(verMatch![1]);
    const minor = Number(verMatch![2]);
    const patch = Number(verMatch![3]);

    const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      engines?: { node?: string };
    };
    const range = rootPkg.engines?.node ?? '';
    const rangeMatch = /^>=(\d+)\.(\d+)\.(\d+) <(\d+)$/.exec(range);
    expect(rangeMatch, `unexpected engines.node: ${range}`).not.toBeNull();
    const minMajor = Number(rangeMatch![1]);
    const minMinor = Number(rangeMatch![2]);
    const minPatch = Number(rangeMatch![3]);
    const maxMajor = Number(rangeMatch![4]);
    expect(minMajor).toBe(major);
    expect(maxMajor).toBe(major + 1);
    expect(
      minor > minMinor || (minor === minMinor && patch >= minPatch),
      `.node-version (${nodeVersion}) must satisfy engines.node (${range})`,
    ).toBe(true);

    const npmrc = readFileSync(join(root, '.npmrc'), 'utf8');
    expect(npmrc).toMatch(/^engine-strict=true$/m);

    const workspaceDirs = [
      ...readdirSync(join(root, 'apps')).map((d) => join('apps', d)),
      ...readdirSync(join(root, 'packages')).map((d) => join('packages', d)),
      ...readdirSync(join(root, 'packages/categories')).map((d) => join('packages/categories', d)),
    ];
    for (const dir of workspaceDirs) {
      const pkgPath = join(root, dir, 'package.json');
      if (!existsSync(pkgPath)) continue;
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { engines?: { node?: string } };
      if (pkg.engines?.node !== undefined) {
        expect(pkg.engines.node, dir).toBe(range);
      }
    }
  });

  it('pins the Dockerfile base image to .node-version and copies .npmrc before install', () => {
    const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(new RegExp(`^FROM node:${nodeVersion.replaceAll('.', '\\.')}-slim$`, 'm'));
    const npmrcCopy = dockerfile.indexOf('.npmrc');
    const installLine = dockerfile.indexOf('RUN pnpm install');
    expect(npmrcCopy).toBeGreaterThan(-1);
    expect(npmrcCopy).toBeLessThan(installLine);
  });

  it('uses .node-version for every workflow setup-node step (except the Node 24 Neon action binary)', () => {
    const wfDir = join(root, '.github/workflows');
    for (const file of readdirSync(wfDir).filter((f) => f.endsWith('.yml'))) {
      const text = readFileSync(join(wfDir, file), 'utf8');
      const setupBlocks = [...text.matchAll(/uses:\s*actions\/setup-node@[^\n]+\n(?:\s+with:\n((?:\s+\S[^\n]*\n)+))?/g)];
      for (const match of setupBlocks) {
        const withBlock = match[1] ?? '';
        if (/node-version-file:\s*\.node-version\b/.test(withBlock)) continue;
        // preview.yml keeps Node 24 solely for neondatabase/create-branch-action v6 (using: node24),
        // followed immediately by saving NEON_ACTION_NODE and activating .node-version.
        const after = text.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 400);
        expect(
          file === 'preview.yml' && /node-version:\s*24\b/.test(withBlock) && /NEON_ACTION_NODE=/.test(after) && /node-version-file:\s*\.node-version\b/.test(after),
          `${file} has setup-node without node-version-file: .node-version:\n${match[0]}`,
        ).toBe(true);
      }
    }
  });
});
