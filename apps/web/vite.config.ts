import { readFileSync, readdirSync, writeFileSync, createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';
import { defineConfig, type Plugin, type ResolvedConfig, type Rolldown } from 'vite';
import react from '@vitejs/plugin-react';
import { forSite, itemFile, namedStills, OWN_FILE, ownFiles, shippedItems } from './scripts/three-items.mjs';
import { INLINED, inlineText, missingHashes } from './scripts/inline.mjs';
import { packModels } from './src/art/modelIndex.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Development only: serve bottle photos at /dev-img/bottles/<path> straight from the files listed
 * in docs/bottle-images.json, so a local API seeded with IMAGE_BASE_URL=http://localhost:5173/dev-img/bottles
 * shows the same photos production serves from img.ripwildcard.com (R2).
 */
function devBottlePhotos(): Plugin {
  return {
    name: 'dev-bottle-photos',
    apply: 'serve',
    configureServer(server) {
      const manifest = JSON.parse(readFileSync(`${root}/docs/bottle-images.json`, 'utf8')) as {
        images: Record<string, { source: string; path: string }>;
      };
      const byPath = new Map(Object.values(manifest.images).map((i) => [i.path, `${root}/${i.source}`]));
      server.middlewares.use('/dev-img/bottles/', (req, res, next) => {
        const file = byPath.get(decodeURIComponent((req.url ?? '').replace(/^\//, '').split('?')[0]!));
        if (!file || !existsSync(file)) return next();
        res.setHeader('content-type', file.endsWith('.png') ? 'image/png' : 'image/webp');
        res.setHeader('cache-control', 'public, max-age=31536000, immutable');
        createReadStream(file).pipe(res);
      });
    },
  };
}

/**
 * The 3D items (art/items3d.ts): a small JSON each (and, for some, a picture skin
 * and a mesh, not in git), fetched when an item is opened, and its stills
 * (three-stills/, drawn by scripts/three-stills.mjs, not in git), named by their picture so they are
 * cached for good. `virtual:models` tells the app which there are. Development serves every
 * fitted item; the list and a build have only those that passed as real renders (_passes.json), and
 * a production build (and the e2e builds that stand in for it) none of a category held back until its launch (HELD_BACK).
 */
function threeItems(): Plugin {
  const stills = fileURLToPath(new URL('three-stills/', import.meta.url));
  let production = false;
  /** Carries what the live site does: production, and the e2e builds that measure it (e2e/budget.spec.ts). */
  let live = false;
  const drawings = () => namedStills((existsSync(`${stills}_index.json`) ? JSON.parse(readFileSync(`${stills}_index.json`, 'utf8')) : {}) as Record<string, { hash: string; box?: true }>, shippedItems(live));
  const index = () => drawings().named;
  return {
    name: 'three-items',
    configResolved(config) {
      production = config.command === 'build' && config.mode === 'production';
      live = production || (config.command === 'build' && config.mode === 'e2e');
    },
    resolveId: (id) => (id === 'virtual:models' ? '\0models' : undefined),
    load(id) {
      if (id !== '\0models') return;
      const { named: drawn, families } = drawings();
      const missing = shippedItems(live).filter((i) => !drawn[i.id]);
      if (production && missing.length) throw new Error(`${missing.length} 3D items have no still (${missing[0]!.id} …): run pnpm --filter @rip/web three:stills`);
      // As one short string: it is in the first download (art/modelIndex.ts).
      return `export default ${JSON.stringify(packModels(shippedItems(live).filter((i) => !families.some((f) => i.id.startsWith(f.prefix))).map((i) => ({ id: i.id, hash: String(drawn[i.id]?.hash ?? 0), box: !!drawn[i.id]?.box })), families))}`;
    },
    configureServer(server) {
      server.middlewares.use('/three-items/', (req, res, next) => {
        const file = (req.url ?? '').replace(/^\//, '').split('?')[0]!;
        // An empty page for scripts/three-stills.mjs and scripts/three-fit/render.mjs.
        if (file === 'blank.html') return void res.setHeader('content-type', 'text/html').end('<!doctype html>');
        // Its description, or its skin or mesh.
        const path = (/^[\w-]+\.json$/.test(file) || OWN_FILE.test(file)) && (file === '_passes.json' || itemFile(file));
        if (!path) return next();
        res.setHeader('content-type', file.endsWith('.webp') ? 'image/webp' : file.endsWith('.bin') ? 'application/octet-stream' : 'application/json');
        if (file === '_passes.json') res.end(JSON.stringify(shippedItems(live)));
        else if (file.endsWith('.json')) res.end(forSite(readFileSync(path as string, 'utf8')));
        else createReadStream(path as string).pipe(res);
      });
      server.middlewares.use('/assets/stills/', (req, res) => {
        const [, id, kind] = /^\/([\w-]+)\.\w+?(\.[sb])?\.webp$/.exec(req.url ?? '') ?? [];
        const path = `${stills}${id}${kind ?? ''}.webp`;
        if (!id || !existsSync(path)) return void Object.assign(res, { statusCode: 404 }).end();
        res.setHeader('content-type', 'image/webp');
        createReadStream(path).pipe(res);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'three-items/_passes.json', source: JSON.stringify(shippedItems(live)) });
      const drawn = index();
      // What each still is called here: the iPhone app shows every item by it (ItemStills.swift), so its
      // address and shape must not change; previews read it too (scripts/three-borrow.mjs).
      this.emitFile({ type: 'asset', fileName: 'three-items/_stills.json', source: JSON.stringify(Object.fromEntries(shippedItems(live).flatMap(({ id }) => (drawn[id] ? [[id, { hash: drawn[id].hash, box: drawn[id].box }]] : [])))) });
      for (const { id } of shippedItems(live)) {
        this.emitFile({ type: 'asset', fileName: `three-items/${id}.json`, source: forSite(readFileSync(itemFile(`${id}.json`)!, 'utf8')) });
        for (const file of ownFiles(id)) {
          const path = itemFile(file);
          if (path) this.emitFile({ type: 'asset', fileName: `three-items/${file}`, source: readFileSync(path) });
          else if (production) throw new Error(`three-items: ${file} isn't on this machine (skins and meshes are not in git)`);
        }
        if (drawn[id]) for (const s of ['', '.s', ...(drawn[id].box ? ['.b'] : [])]) this.emitFile({ type: 'asset', fileName: `assets/stills/${id}.${drawn[id].hash}${s}.webp`, source: readFileSync(`${stills}${id}${s}.webp`) });
      }
    },
  };
}

/**
 * A production build has to know its API, Google's web client, Apple's Services ID
 * (apps/web/.env.production) and the MapKit JS token (~/.config/wildcard/prod.env; tools/deploy/web.sh
 * passes it). Without them the app calls localhost, a sign-in button silently disappears, or
 * address search goes quiet, so the build fails instead. Other modes (dev, test) don't need them.
 */
function requireProductionEnv(): Plugin {
  return {
    name: 'require-production-env',
    apply: 'build',
    configResolved(config) {
      if (config.mode !== 'production') return;
      const missing = ['VITE_API_BASE_URL', 'VITE_GOOGLE_CLIENT_ID', 'VITE_APPLE_SERVICES_ID', 'VITE_MAPKIT_TOKEN'].filter((key) => !config.env[key]);
      if (missing.length > 0) throw new Error(`Production build needs ${missing.join(', ')} (see apps/web/.env.production; use tools/deploy/web.sh).`);
    },
  };
}

/** The chunk of `module` last, after every chunk it can't run without. */
function filesOf(bundle: Rolldown.OutputBundle, module: string): string[] {
  const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
  const root = chunks.find((c) => c.facadeModuleId?.endsWith(module));
  if (!root) throw new Error(`early.js: the build has no chunk for ${module}`);
  const seen = new Set<string>();
  const walk = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    chunks.find((c) => c.fileName === name)?.imports.forEach(walk);
  };
  walk(root.fileName);
  return [...seen].reverse();
}

/** The app's own stylesheet: always in the page (selfContained), so no screen asks for it again. */
const APP_CSS = /^assets\/index-[\w-]+\.css$/;

/**
 * Each screen lists what it needs loaded, the app's stylesheet too. That one is in the page, and a second
 * copy would come last, over the screen's own styles: the lists name the app's script in its place, which
 * is always there already. (Vite's own hook for these lists, resolveDependencies, isn't given stylesheets.)
 */
function appStylesOnce(): Plugin {
  return {
    name: 'app-styles-once',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
        const entry = chunks.find((c) => c.isEntry && c.facadeModuleId?.endsWith('index.html'));
        const sheet = Object.keys(bundle).find((f) => APP_CSS.test(f));
        if (!entry || !sheet) return;
        for (const c of chunks) {
          c.code = c.code.replaceAll(`"${sheet}"`, `"${entry.fileName}"`);
          if (c.code.includes(sheet)) throw new Error(`${c.fileName} still asks for ${sheet}, which is in the page`);
        }
      },
    },
  };
}

/**
 * The shelf's first packs as pictures inside the page (early-boxes.json, drawn from the live shelf by
 * scripts/early-boxes.mjs just before a deploy). Without the file the first screen draws them a moment later.
 */
function earlyBoxes(): { html: string; ready: string } {
  const file = process.env.EARLY_BOXES ?? fileURLToPath(new URL('early-boxes.json', import.meta.url));
  if (!existsSync(file)) return { html: '', ready: '' };
  const boxes = JSON.parse(readFileSync(file, 'utf8')) as { slug: string; name: string; key: string; image: string }[];
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const box = (b: (typeof boxes)[number]) => `<span class="early-box" data-slug="${esc(b.slug)}" data-key="${esc(b.key)}"><img src="${b.image}" alt="" /><span class="early-shine"></span></span>`;
  return { ready: ' data-ready="1"', html: `<div class="early-boxes"><b class="early-light"></b>${boxes.map(box).join('')}<h3>${esc(boxes[0]!.name)}</h3></div>` };
}

/** The page with its two scripts and the app's stylesheet inside it. */
function selfContained(html: string, bundle: Rolldown.OutputBundle): string {
  const missing = missingHashes();
  if (missing.length) throw new Error(`public/_headers: script-src needs ${missing.map((m) => `${m.hash} (${m.file})`).join(' and ')} in place of the old hash`);
  let out = html;
  /** Exactly one of each, or the page isn't what this was written for. */
  const swap = (from: RegExp, to: (m: RegExpExecArray) => string) => {
    const m = from.exec(out);
    if (!m) throw new Error(`index.html: nothing matches ${from}`);
    out = out.slice(0, m.index) + to(m) + out.slice(m.index + m[0].length);
  };
  for (const file of INLINED) swap(new RegExp(`<script src="/${file.replace('.', '\\.')}"([^>]*)></script>`), (m) => `<script${m[1]}>${inlineText(file)}</script>`);
  const sheets = Object.keys(bundle).filter((f) => APP_CSS.test(f));
  if (sheets.length !== 1) throw new Error(`One stylesheet named index-*.css expected, not ${sheets.length}: ${sheets.join(' ')}`);
  swap(new RegExp(`<link rel="stylesheet"[^>]*href="/${sheets[0]}"[^>]*>`), () => {
    const css = String((bundle[sheets[0]!] as Rolldown.OutputAsset).source);
    if (/<\/style/i.test(css) || /url\((?!['"]?(?:\/|data:))/.test(css)) throw new Error("The app's stylesheet can't go in the page as it is");
    return `<style>${css}</style>`;
  });
  return out;
}

/**
 * Each script and stylesheet once more, compressed as far as Brotli goes, for deploy/worker.ts to send.
 * Cloudflare compresses on the fly, quickly rather than well: the app came out a seventh larger.
 */
function compressed(): Plugin {
  let dir = '';
  return {
    name: 'compressed',
    apply: 'build',
    configResolved(c) {
      dir = c.mode === 'production' ? `${c.root}/${c.build.outDir}/assets/` : '';
    },
    closeBundle() {
      if (!dir || !existsSync(dir)) return;
      for (const file of readdirSync(dir)) {
        if (!/\.(js|css)$/.test(file)) continue;
        const raw = readFileSync(dir + file);
        writeFileSync(`${dir}${file}.br`, brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }));
      }
    },
  };
}

/**
 * Makes index.html all the first screen needs. Tells public/early.js where the API is, which files draw
 * the first box (app/earlyBox.ts) and which are each screen's own; and in a build puts the two small
 * scripts and the app's stylesheet in the page itself. They hold up the first picture, and as files of
 * their own they cost a trip to the server each time (the scripts even on a return visit).
 */
export function earlyFiles(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'early-files',
    configResolved(c) {
      config = c;
    },
    buildStart() {
      if (config.command === 'build') this.emitFile({ type: 'chunk', id: 'src/app/earlyBox.ts', name: 'early-box' });
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        // What index.html already loads is left out.
        const box = bundle ? filesOf(bundle, '/app/earlyBox.ts').filter((f) => !html.includes(f)).map((f) => `/${f}`) : ['/src/app/earlyBox.ts'];
        const loaded = new Set([...html.matchAll(/(?:src|href)="\/([^"]+)"/g)].map((m) => m[1]!));
        const screenOf = (module: string) => {
          const files = filesOf(bundle!, module);
          const styles = files.flatMap((f) => [...((bundle![f] as Rolldown.OutputChunk).viteMetadata?.importedCss ?? [])]);
          return [...new Set([...files, ...styles])].filter((f) => !loaded.has(f)).map((f) => `/${f}`).join(' ');
        };
        const attrs = [`data-api="${config.env.VITE_API_BASE_URL ?? 'http://localhost:4000'}"`, `data-box="${box.join(' ')}"`];
        if (config.command === 'serve') attrs.push(`data-region="${config.env.VITE_DEV_REGION ?? 'US-NC'}"`);
        if (bundle) attrs.push(`data-shelf="${screenOf('/features/packs/PacksView.tsx')}"`, `data-pack="${screenOf('/features/packs/PackDetailView.tsx')}"`);
        const boxes = bundle ? earlyBoxes() : { html: '', ready: '' };
        const out = (bundle ? selfContained(html, bundle) : html).replace('id="early-js"', () => attrs.join(' ') + boxes.ready).replace('<!--early-boxes-->', () => boxes.html);
        // The worker's data-state (deploy/worker.ts), in development.
        const state = /^US-([A-Z]{2})$/.exec(config.env.VITE_DEV_REGION ?? 'US-NC')?.[1];
        return config.command === 'serve' && state ? out.replace('<html lang="en">', `<html lang="en" data-state="${state}">`) : out;
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), devBottlePhotos(), threeItems(), requireProductionEnv(), earlyFiles(), appStylesOnce(), compressed()],
  server: { port: 5173, strictPort: true, host: 'localhost' },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          minSize: 8000,
          groups: [
            // React alone: the first box's code (app/earlyBox.ts) needs it and nothing below.
            { name: 'react', test: /[\\/]node_modules[\\/]react[\\/]/, priority: 2 },
            // Two thirds of the app's script, and it only changes when we update it: kept by a browser across deploys.
            { name: 'vendor', test: /[\\/]node_modules[\\/](react-dom|scheduler|react-router|@tanstack)[\\/]/, priority: 1 },
            // Shared pack-box drawing code used by both earlyBox and PackDetailView: one chunk instead of 6 tiny ones.
            { name: 'pack-art', test: /[\\/]src[\\/](art[\\/](color|paths|images|items3d|modelIndex|wildMark|packTheme|faceCache|Guilloche|drawPack)|app[\\/]intro|lib[\\/](money|shelves))\.ts$/, priority: 1 },
          ],
        },
      },
    },
  },
});
