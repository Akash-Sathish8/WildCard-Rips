import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The image installs dependencies from package.json files copied one by one (for caching): a
// workspace package left out has no node_modules in the container, and the API crashes at boot.
describe('Dockerfile', () => {
  it('copies the package.json of every workspace package the API uses', () => {
    const root = join(import.meta.dirname, '../../..');
    const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
    const dirs = ['apps/api', 'packages/core', 'packages/db', 'packages/fairness', ...readdirSync(join(root, 'packages/categories')).map((d) => `packages/categories/${d}`)];
    for (const d of dirs) {
      if (!existsSync(join(root, d, 'package.json'))) continue;
      expect(dockerfile, d).toContain(`COPY ${d}/package.json ${d}/`);
    }
  });
});
