/**
 * Every screen when the API is slow or failing: words, and one way on. Who is signed in still answers
 * (without it the whole app shows its own page, dead-ends.spec.ts).
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { API_PORT } from './env';
import { createUser, signIn } from './support/backend';

const SCREENS = ['/packs', '/packs/her-niche-reserve', '/collection', '/profile/shipments', '/u/somebody'];

async function breakApi(page: Page, answer: (route: Route) => unknown): Promise<void> {
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname !== '/me' && !url.pathname.startsWith('/dev-img'),
    (route) => void answer(route),
  );
}

/** A collector's page is a sheet over the visitor's own collection, which is waiting too. */
const over = (page: Page, path: string) => (path.startsWith('/u/') ? page.getByRole('dialog', { name: '@somebody' }) : page);

for (const path of SCREENS) {
  test(`${path} failing: it says so, and Try again brings it back`, async ({ page, context }) => {
    await signIn(context, createUser({ tag: 'broken' }));
    let broken = true;
    await breakApi(page, (route) => (broken ? route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'Something went wrong on our side. Try again.' } } }) : route.fallback()));
    await page.goto(path);
    const again = over(page, path).getByRole('button', { name: 'Try again' });
    await expect(again).toHaveCount(1, { timeout: 20_000 });
    await expect(again).toBeInViewport({ ratio: 1 });
    broken = false;
    await again.click();
    await expect(again).toHaveCount(0);
  });

  test(`${path} slow: it says so after a few seconds, with Reload`, async ({ page, context }) => {
    await signIn(context, createUser({ tag: 'slow' }));
    // Never answered.
    await breakApi(page, () => undefined);
    await page.goto(path, { waitUntil: 'commit' });
    await expect(over(page, path).getByText('Taking longer than usual.')).toBeInViewport({ ratio: 1, timeout: 14_000 });
    await expect(over(page, path).getByRole('button', { name: 'Reload' })).toHaveCount(1);
  });
}
