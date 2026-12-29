/**
 * The web app's own Vite config on the e2e port, with its own dependency cache so the run never
 * re-optimizes deps under the dev (5173) or parity (5181) servers sharing node_modules/.vite.
 * No hot reload: other work in the tree (another agent, an editor) must not reload the page in
 * the middle of a journey; a run serves the source as it is when each module is first requested.
 * The API's origin comes in as VITE_API_BASE_URL (playwright.config.ts).
 */
import { mergeConfig } from 'vite';
import base from '../vite.config.ts';
import { OUT, WEB_PORT } from './env.ts';

export default mergeConfig(base, {
  // Hosted runners rasterize WebGL on the CPU. Keep every interaction and physics step,
  // but use smaller render targets for the 3D stage in the browser tests.
  define: { 'import.meta.env.VITE_SOFTWARE_3D': JSON.stringify(process.env.CI ? '1' : '0') },
  cacheDir: `node_modules/.vite-${OUT}`,
  server: { port: WEB_PORT, strictPort: true, host: 'localhost', hmr: false },
  clearScreen: false,
});
