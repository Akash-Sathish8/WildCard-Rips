import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Development only: answer /api/* from a local copy of the dashboard's database, with the same
 * handler the data Worker runs in production (packages/data/src/api.ts). Make the file with
 *
 *   pnpm --filter @rip/data refresh --sample    made-up data, labelled as such
 *   pnpm --filter @rip/data refresh --live      the real numbers, read-only
 *
 * DATA_SERVING_FILE points somewhere else. With no file the dashboard shows its empty state.
 */
function localApi(): Plugin {
  const file = process.env.DATA_SERVING_FILE ?? join(root, 'packages/data/.data/serving.sqlite');
  let open: { file: string; db: { close(): void } } | null = null;
  return {
    name: 'wildcard-data-local-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        try {
          const { handleApi } = (await server.ssrLoadModule('@rip/data/api')) as typeof import('@rip/data/api');
          const { openServing } = (await server.ssrLoadModule('@rip/data/local')) as typeof import('@rip/data/local');
          const target = existsSync(file) ? file : ':memory:';
          if (open?.file !== target) {
            open?.db.close();
            open = { file: target, db: openServing(target) };
          }
          const db = open.db as ReturnType<typeof openServing>;
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
          const response = await handleApi(new Request(`http://localhost${req.url}`, { method: req.method, body, headers: { 'x-wildcard': String(req.headers['x-wildcard'] ?? '') } }), {
            db,
            who: 'local',
          });
          if (!response) return next();
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi()],
  server: { port: Number(process.env.DATA_PORT ?? 5183), strictPort: true },
  ssr: { noExternal: ['@rip/data'] },
  build: { target: 'es2022', sourcemap: false },
});
