#!/usr/bin/env node
/**
 * Scaffold and install a new product category.
 *
 *   pnpm new:category <id> "<Display name>" <noun> <nouns>
 *   pnpm new:category watches "Watches" watch watches
 *
 * Copies packages/categories/_template to packages/categories/<id>, renames everything in it,
 * adds it to INSTALLED_CATEGORIES in apps/api/src/registry.ts and to the API's dependencies, then
 * runs pnpm install. After that: fill in the TODOs in the new package (fields, verifier, price,
 * shipping, catalog), `pnpm --filter @rip/category-<id> test`, then `pnpm db:seed` stocks its packs.
 * The apps need no change: they read the category from GET /packs.
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [id, displayName, noun, nouns] = process.argv.slice(2);

function fail(message) {
  console.error(`${message}\n\nUsage: pnpm new:category <id> "<Display name>" <noun> <nouns>\n  e.g. pnpm new:category watches "Watches" watch watches`);
  process.exit(1);
}

if (!id || !displayName || !noun || !nouns) fail('Missing arguments.');
if (!/^[a-z][a-z0-9-]{1,31}$/.test(id)) fail(`Bad id "${id}": lower case letters, digits and dashes, starting with a letter.`);
const target = join(root, 'packages/categories', id);
if (existsSync(target)) fail(`packages/categories/${id} already exists.`);

const camel = id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const pascal = camel[0].toUpperCase() + camel.slice(1);
const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

// 1. Copy the template (without build output) and rename everything in it.
const source = join(root, 'packages/categories/_template');
cpSync(source, target, { recursive: true, filter: (p) => !/[/\\](node_modules|\.turbo|dist)([/\\]|$)/.test(p) });

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
for (const file of walk(target)) {
  let s = readFileSync(file, 'utf8');
  s = s
    .replace(/@rip\/category-template/g, `@rip/category-${id}`)
    .replace(/'template'/g, `'${id}'`)
    .replace(/"template-/g, `"${id}-`)
    .replace(/displayName: 'Template'/g, `displayName: '${q(displayName)}'`)
    .replace(/noun: \{ one: 'item', many: 'items' \}/g, `noun: { one: '${q(noun)}', many: '${q(nouns)}' }`)
    .replace(/Template/g, pascal)
    .replace(/template/g, camel);
  if (file.endsWith(join('src', 'index.ts'))) {
    s = s.replace(/^\/\*\*[\s\S]*?\*\/\n/, `/**\n * The ${displayName} category. Scaffolded by \`pnpm new:category\`: replace every TODO.\n * See packages/categories/README.md for what each part does.\n */\n`);
  }
  writeFileSync(file, s);
}

// 2. Install it in the API: one entry in INSTALLED_CATEGORIES, one dependency.
const registryPath = join(root, 'apps/api/src/registry.ts');
let registry = readFileSync(registryPath, 'utf8');
const importMark = '// new:category adds imports above this line';
const entryMark = '  // new:category adds entries above this line';
if (!registry.includes(importMark) || !registry.includes(entryMark)) fail('apps/api/src/registry.ts is missing the new:category markers.');
registry = registry
  .replace(importMark, `import { create${pascal}Plugin, parse${pascal}Catalog } from '@rip/category-${id}';\n${importMark}`)
  .replace(
    entryMark,
    `  {\n    id: '${id}',\n    plugin: () => create${pascal}Plugin() as CategoryPlugin,\n    catalog: async () => parse${pascal}Catalog((await import('@rip/category-${id}/catalog.json', { with: { type: 'json' } })).default),\n  },\n${entryMark}`,
  );
writeFileSync(registryPath, registry);

const apiPkgPath = join(root, 'apps/api/package.json');
const apiPkg = JSON.parse(readFileSync(apiPkgPath, 'utf8'));
apiPkg.dependencies[`@rip/category-${id}`] = 'workspace:*';
apiPkg.dependencies = Object.fromEntries(Object.entries(apiPkg.dependencies).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(apiPkgPath, `${JSON.stringify(apiPkg, null, 2)}\n`);

execSync('pnpm install', { cwd: root, stdio: 'inherit' });

console.log(`
Created packages/categories/${id} (@rip/category-${id}) and installed it in apps/api/src/registry.ts.

Next:
  1. Fill in the TODOs in packages/categories/${id}/src/index.ts (fields, verifier, price, shipping, shelves).
  2. Put the starting stock in packages/categories/${id}/data/catalog.json.
  3. pnpm --filter @rip/category-${id} test
  4. pnpm db:seed   (stocks only the new packs; existing ones are skipped)
Photos: add entries keyed by product key to docs/bottle-images.json. The apps need no change.
Switch it off somewhere without a deploy with the category:${id} feature flag.
`);
