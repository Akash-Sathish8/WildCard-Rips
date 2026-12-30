/**
 * Local-only Gaming demo: a disposable database, set up as Playwright does it, and one player who can
 * see the category (it is off for everyone else). Prints the address and how to sign in.
 */
import { createServer } from 'vite';

Object.assign(process.env, {
  E2E_API_PORT: '4276',
  E2E_WEB_PORT: '5276',
  E2E_OUT: 'gaming',
  E2E_DATABASE_URL: 'postgres://localhost:5432/rip_test_gaming',
});
const { API_URL, DEV_REGION, WEB_URL } = await import('./env');
Object.assign(process.env, { VITE_API_BASE_URL: API_URL, VITE_DEV_REGION: DEV_REGION, VITE_GOOGLE_CLIENT_ID: '', VITE_MAPKIT_TOKEN: '' });
const web = await createServer({ configFile: 'e2e/vite.config.ts' });
await web.listen();
await import('./start-api');
for (let attempt = 0; attempt < 90; attempt++) {
  if (await fetch(API_URL + '/health').then((r) => r.ok, () => false)) {
    const { createUser } = await import('./support/backend');
    const { showGaming } = await import('./support/gaming');
    const user = createUser({ tag: 'gaming' });
    showGaming(user);
    web.printUrls();
    console.log(`Gaming packs: ${WEB_URL}/packs/gaming-25\nSign in as ${user.email} (the code is in test-results/gaming-api.log), or in the page's console:\n  document.cookie = 'rip_session=${user.token}; path=/'`);
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
