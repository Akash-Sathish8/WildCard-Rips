/**
 * Safari before 17.2 (iOS 16, 17.0, 17.1): no CSS `linear()`, and `element.animate()` throws on an
 * easing it can't read. Every sheet used to animate with a `linear()` spring, so on those phones
 * the first sheet took the whole app down to the error screen (2026-12-13 audit). Today's browsers
 * can't show that, so this page is made to behave like the old Safari: `CSS.supports` says no to
 * `linear()` and `animate()` throws on it, and (iOS 15.0-15.3) there is no `crypto.randomUUID`.
 * Then: sign in by email, and Add funds opens.
 */
import { expect, test } from '@playwright/test';
import { createUser, signIn, OLD_PASSWORD } from './support/backend';
import { enterCode, expectPacks, expectSignedIn, openEmailSignIn, openTab, submitEmailAndPassword } from './support/ui';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // iOS 15.0-15.3: no crypto.randomUUID (every keyed write, Add funds and Withdraw included).
    Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true });
    const supports = CSS.supports.bind(CSS) as (a: string, b?: string) => boolean;
    CSS.supports = ((a: string, b?: string) => (/linear\(/.test(`${a} ${b ?? ''}`) ? false : supports(a, b))) as typeof CSS.supports;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const easings = [
        typeof options === 'object' && options ? options.easing : undefined,
        ...(Array.isArray(frames) ? frames.map((f) => (f as Keyframe).easing) : []),
      ];
      if (easings.some((e) => typeof e === 'string' && e.includes('linear('))) throw new TypeError(`Invalid easing: ${easings.join(' ')}`);
      return animate.call(this, frames, options);
    };
  });
});

test('old Safari: signing in by email and Add funds open their sheets', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const user = createUser({ tag: 'oldsafari', password: true });
  await page.goto('/');
  await expectPacks(page);
  await openEmailSignIn(page);
  const started = await submitEmailAndPassword(page, user.email, OLD_PASSWORD);
  expect(started.status()).toBe(200);
  await enterCode(page, user.email, started);
  await expectSignedIn(page);

  await openTab(page, 'Wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  await expect(page.getByRole('dialog', { name: 'Add funds' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('old Safari: a signed-in player opens Add funds from the header', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'oldsafari2' }));
  await page.goto('/');
  await expectPacks(page);
  await page.getByLabel(/^Balance \$.*Add funds$/).first().click();
  await expect(page.getByRole('dialog', { name: 'Add funds' })).toBeVisible();
});
