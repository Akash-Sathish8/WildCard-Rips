import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Builds paycheck/index.html (the wallet button on its own) with the production settings
// (apps/web/.env.production), for paycheck/run.mjs. Never deployed: dist/ is git-ignored.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/__paycheck/',
  envDir: fileURLToPath(new URL('..', import.meta.url)),
  plugins: [react()],
  build: { target: 'es2022', outDir: fileURLToPath(new URL('./dist', import.meta.url)), emptyOutDir: true },
});
