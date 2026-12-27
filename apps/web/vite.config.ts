import { readFileSync, createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin, type ResolvedConfig, type Rolldown } from 'vite';
import react from '@vitejs/plugin-react';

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

/** Tells public/early.js (index.html) where the API is and which files draw the first box (app/earlyBox.ts). */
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
        const attrs = [`data-api="${config.env.VITE_API_BASE_URL ?? 'http://localhost:4000'}"`, `data-box="${box.join(' ')}"`];
        if (config.command === 'serve') attrs.push(`data-region="${config.env.VITE_DEV_REGION ?? 'US-NC'}"`);
        const out = html.replace('id="early-js"', attrs.join(' '));
        // The worker's data-state (deploy/worker.ts), in development.
        const state = /^US-([A-Z]{2})$/.exec(config.env.VITE_DEV_REGION ?? 'US-NC')?.[1];
        return config.command === 'serve' && state ? out.replace('<html lang="en">', `<html lang="en" data-state="${state}">`) : out;
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), devBottlePhotos(), requireProductionEnv(), earlyFiles()],
  server: { port: 5173, strictPort: true, host: 'localhost' },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022', sourcemap: true },
});
