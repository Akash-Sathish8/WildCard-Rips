/**
 * The keyboard up on a small phone: about 280px of screen is left. The field being typed in and the button
 * after it are both in it, on every form on the way to a first rip. iPhone SE in Safari (the keyboard
 * covers the page; only visualViewport says so) and a small Android in Chrome (the page gets shorter).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createUser, deposit, ops, signIn, uniqueEmail } from './support/backend';
import { enterCode, gate, submitEmailAndPassword } from './support/ui';

type Keyboard = { __keyboard: (height: number) => void };
const PHONES = [
  { name: 'iPhone SE', viewport: { width: 375, height: 548 }, keyboard: 260, covers: true },
  { name: 'small Android', viewport: { width: 360, height: 616 }, keyboard: 270, covers: false },
];

for (const phone of PHONES)
  test.describe(phone.name, () => {
    test.use({ viewport: phone.viewport });

    test.beforeEach(async ({ page }, info) => {
      test.skip(!info.project.name.endsWith('phone'), 'a phone’s keyboard');
      if (!phone.covers) return;
      await page.addInitScript(() => {
        const vv = window.visualViewport!;
        let up = 0;
        Object.defineProperty(vv, 'height', { get: () => window.innerHeight - up });
        (window as unknown as Keyboard).__keyboard = (height) => {
          up = height;
          vv.dispatchEvent(new Event('resize'));
          // Drawn, for the pictures (WALK_SHOTS).
          const drawn = document.getElementById('e2e-keyboard') ?? document.documentElement.appendChild(Object.assign(document.createElement('div'), { id: 'e2e-keyboard' }));
          drawn.setAttribute('style', `position:fixed;inset:auto 0 0;height:${height}px;background:#3a3a55;z-index:9999;pointer-events:none`);
        };
      });
    });

    const keyboard = (page: Page, height: number) =>
      phone.covers
        ? page.evaluate((h) => (window as unknown as Keyboard).__keyboard(h), height)
        : page.setViewportSize({ width: phone.viewport.width, height: phone.viewport.height - height });

    /** Tap into `field`: it, and `button`, whole and above the keyboard, neither over the other. */
    async function typing(page: Page, name: string, field: Locator, button: Locator) {
      const visible = phone.viewport.height - phone.keyboard;
      await field.focus();
      await keyboard(page, phone.keyboard);
      await expect(async () => {
        const [f, b] = [(await field.boundingBox())!, (await button.boundingBox())!];
        expect(f.y, `${name}: the field's top`).toBeGreaterThanOrEqual(56);
        expect(f.y + f.height, `${name}: the field is over the button`).toBeLessThanOrEqual(b.y);
        expect(b.y + b.height, `${name}: the button is over the keyboard`).toBeLessThanOrEqual(visible);
      }).toPass({ timeout: 5_000 });
      if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/${phone.name}-${name}.png` });
      // Down again: everything is back as it was.
      await keyboard(page, 0);
      await expect(page.locator('html[data-short]')).toHaveCount(0);
    }

    test('signing up, field by field', async ({ page }) => {
      await page.goto('/packs/daily-wear');
      await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
      const sheet = gate(page);
      const next = sheet.getByRole('button', { name: 'Continue', exact: true });
      await typing(page, '1 email', sheet.getByRole('textbox', { name: 'Email' }), next);
      await typing(page, '2 password', sheet.getByLabel('Password', { exact: true }), next);
      await expect(sheet.getByText('$25.00')).toBeVisible();

      const email = uniqueEmail('kb');
      ops('invite:add', email);
      const started = await submitEmailAndPassword(page, email, 'a long password');
      await typing(page, '3 code', sheet.getByRole('textbox', { name: '6-digit code' }), sheet.getByRole('button', { name: 'Sign in', exact: true }));
      await enterCode(page, email, started);
      await sheet.getByRole('checkbox').check();
      await next.click();

      const details = page.getByRole('dialog', { name: 'Your details' });
      for (const name of ['First name', 'Street address', 'ZIP code']) await typing(page, `4 ${name}`, details.getByRole('textbox', { name }), details.getByRole('button', { name: 'Continue', exact: true }));
    });

    test('adding funds, another amount', async ({ page, context }) => {
      const user = createUser({ tag: 'kb' });
      await deposit(user, 50);
      await signIn(context, user);
      await page.goto('/wallet');
      await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
      const funds = page.getByRole('dialog', { name: 'Add funds' });
      await typing(page, '5 amount', funds.getByRole('textbox').first(), funds.getByRole('button', { name: /^Add \$/ }));
    });
  });
