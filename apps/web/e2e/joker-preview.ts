/** Local-only Joker demo. Rebuild the disposable database with the same setup Playwright uses. */
import { createServer } from 'vite';

Object.assign(process.env, {
  JOKER_PREVIEW: '1',
  E2E_API_PORT: '4266',
  E2E_WEB_PORT: '5266',
  E2E_OUT: 'joker',
  E2E_DATABASE_URL: 'postgres://localhost:5432/rip_test_joker',
});
const { API_URL, DEV_REGION } = await import('./env');
Object.assign(process.env, { VITE_API_BASE_URL: API_URL, VITE_DEV_REGION: DEV_REGION, VITE_GOOGLE_CLIENT_ID: '', VITE_MAPKIT_TOKEN: '' });
const web = await createServer({ configFile: 'e2e/vite.config.ts' });
await web.listen();
await import('./start-api');
for (let attempt = 0; attempt < 90; attempt++) {
  if (await fetch(API_URL + '/health').then((r) => r.ok, () => false)) {
    web.printUrls();
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
