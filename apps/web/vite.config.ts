import { readFileSync, createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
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

export default defineConfig({
  plugins: [react(), devBottlePhotos()],
  server: { port: 5173, strictPort: true, host: 'localhost' },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022', sourcemap: true },
});
