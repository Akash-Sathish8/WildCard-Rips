/**
 * The opening players get (2026-12-23's): it plays by itself, with nothing on it but the vault, and a tap
 * anywhere goes straight to the pull. None of First Light (first-light.spec.ts) is on the stage.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';

test.skip(process.env.VITE_VAULT_LIGHT === '1', 'First Light is on');

test.beforeEach(async ({ context, page }) => {
  const user = createUser({ tag: 'opening' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await page.goto('/packs/her-niche-reserve');
});

test('opens by itself, and keeping the pull adds nothing round it', async ({ page }) => {
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: 'Opening Ace' });
  const skip = stage.getByRole('button', { name: 'Skip', exact: true });
  await expect(skip).toHaveCSS('opacity', '0');
  await expect(stage.locator('.vault-cue, .vault-veil, .by-hand')).toHaveCount(0);
  await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeVisible({ timeout: 40_000 });
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();
  await expect(stage.locator('.vault-settled')).toHaveCount(0);
});

test('a sale runs the balance up to its new figure', async ({ page }) => {
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: 'Opening Ace' });
  await stage.getByRole('button', { name: 'Skip', exact: true }).click();
  const sell = stage.getByRole('button', { name: /^Sell back \$/ });
  await expect(sell).toBeVisible();
  // Every figure the pill shows, as it shows it. A test machine drawing 3D in software can freeze for longer than
  // the whole run-up: to the page, no frame is more than 50 ms after the last.
  await page.evaluate(() => {
    const draw = window.requestAnimationFrame.bind(window);
    let real = performance.now();
    let told = real;
    window.requestAnimationFrame = (frame) =>
      draw((ts) => {
        if (ts > real) {
          told += Math.min(50, ts - real);
          real = ts;
        }
        frame(told);
      });
    const pill = document.querySelector('.rip-pill')!;
    const seen = ((window as unknown as { seen: Set<string> }).seen = new Set([pill.textContent!]));
    new MutationObserver(() => seen.add(pill.textContent!)).observe(pill, { subtree: true, childList: true, characterData: true });
  });
  await sell.click();
  await expect(stage.getByText(/^Sold back for /)).toBeVisible();
  // More than the old figure and the new one.
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.size)).toBeGreaterThan(3);
});

test('a tap anywhere on the vault goes straight to the pull', async ({ page }) => {
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: 'Opening Ace' });
  await expect(stage.getByRole('button', { name: 'Skip', exact: true })).toBeAttached();
  const box = (await stage.locator('.vault-stage').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.3);
  await expect(stage.locator('.vault-door')).toBeHidden({ timeout: 2_000 });
  await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeVisible();
});
