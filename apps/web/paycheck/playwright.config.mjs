import { defineConfig } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.SIGNIN_CHECK_PORT ?? 8797);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SIGNIN_CHECK_PORT');
const baseURL = `https://127.0.0.1:${port}`;
const web = fileURLToPath(new URL('../', import.meta.url));
// Serve the deploy config without its account or routes. Paths are relative to the copy.
const config = JSON.parse(readFileSync(`${web}deploy/wrangler.jsonc`, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
delete config.account_id;
delete config.routes;
delete config.$schema;
config.name += '-signin-check';
config.main = '../' + config.main;
config.assets.directory = '../' + config.assets.directory;
mkdirSync(`${web}deploy/.wrangler`, { recursive: true });
writeFileSync(`${web}deploy/.wrangler/signin.json`, JSON.stringify(config));

export default defineConfig({
  testMatch: 'candidate.mjs',
  outputDir: '../test-results/signin',
  reporter: 'list',
  timeout: 180_000,
  workers: 1,
  use: { baseURL, ignoreHTTPSErrors: true },
  webServer: {
    cwd: web,
    command: `pnpm exec wrangler dev --local --ip 127.0.0.1 --port ${port} --local-protocol https --config deploy/.wrangler/signin.json`,
    // Polling: wrangler watches every file of the build, and on a Mac a program with more than 10,240 files
    // open can't start another it has pipes to ("spawn EBADF"). The build passed that with its 3D models.
    // The interval is for text files; pictures are still looked at every 300 ms (about half a core while this runs).
    env: { SIGNIN_LOGINS: '', SIGNIN_PASSWORD: '', CHOKIDAR_USEPOLLING: '1', CHOKIDAR_INTERVAL: '3600000' },
    url: baseURL,
    ignoreHTTPSErrors: true,
    timeout: 90_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
