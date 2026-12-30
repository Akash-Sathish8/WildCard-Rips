import { expect, test } from '@playwright/test';
import { browsers, check } from './live-signin.mjs';

for (const browser of browsers) {
  test(browser.name, async ({ request, baseURL }) => {
    // Playwright accepts some 4xx responses as ready. This build must serve the page.
    expect((await request.get('/', { maxRedirects: 0 })).status()).toBe(200);
    expect(await check(browser, baseURL)).toEqual([]);
  });
}
