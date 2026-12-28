import { expect, test } from '@playwright/test';
import { createUser, signIn } from './support/backend';
import { gate } from './support/ui';

const packs = '/packs?shelf=fragrances:him';

test('interrupting a Vault switch reverses the displayed layer without a flash', async ({ page }) => {
  await page.goto(packs);
  // The 200 ms fade, stretched: on a slow CI machine the Vault took longer than that to render, the
  // fade was over before it could be caught, and the test failed (CI, 2026-12-15). Interrupted at
  // the same point of the curve (30%), it checks the same thing on any machine.
  await page.addStyleTag({ content: '.pk-layer { --dur-fade: 10s !important; }' });
  const vault = page.getByRole('radio', { name: 'Vault' });
  await expect(vault).toBeVisible();
  const result = await vault.evaluate(async (button) => {
    const shelf = document.querySelector<HTMLElement>('.pk-segmented [data-value="him"]')!;
    (button as HTMLElement).click();
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    while (!document.querySelector('.vv')) await frame();
    const layer = document.querySelector('.vv')!.closest('.pk-layer')!;
    const opacity = () => Number(getComputedStyle(layer).opacity) * Number(getComputedStyle(layer.firstElementChild!).opacity);
    // Interrupt at a known frame, independently of browser frame rate or React scheduling.
    for (const animation of layer.getAnimations()) {
      animation.pause();
      animation.currentTime = Number(animation.effect?.getComputedTiming().duration ?? 0) * 0.3;
    }
    const before = opacity();
    shelf.click();
    while (layer.isConnected && !layer.hasAttribute('inert')) await frame();
    return { before, after: opacity() };
  });
  expect(result.before).toBeGreaterThan(0);
  expect(result.before).toBeLessThan(0.65);
  expect(result.after).toBeLessThanOrEqual(result.before + 0.02);
  await expect(page.locator('.vv')).toHaveCount(0);
});

test('tall screens keep the centered shelf stationary throughout a Vault switch', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.goto(packs);
  const row = page.locator('.pk-shelf-row');
  await expect(row.locator('.pk-box-btn').first()).toBeVisible();
  const start = (await row.boundingBox())!.y;
  await page.getByRole('radio', { name: 'Vault' }).click();
  await expect(row).toHaveCount(0);
  const positions = await page.getByRole('radio', { name: 'For Him' }).evaluate(async (button) => {
    (button as HTMLElement).click();
    const ys: number[] = [];
    for (let i = 0; i < 60; i++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const el = document.querySelector('.pk-shelf-row');
      if (el) ys.push(el.getBoundingClientRect().top);
      if (el && !document.querySelector('.vv')) break;
    }
    return ys;
  });
  expect(positions.length).toBeGreaterThan(1);
  expect(Math.max(...positions.map((y) => Math.abs(y - start)))).toBeLessThan(2);
});

test('Vault filters keep the drawn row and its horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(packs);
  await page.getByRole('radio', { name: 'Vault' }).click();
  const chips = page.getByRole('radiogroup', { name: 'Category' });
  const row = page.getByRole('region', { name: 'Fragrances' }).locator('.vv-row').first();
  await expect(row).toBeVisible();
  const x = await row.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    return el.scrollLeft;
  });
  expect(x).toBeGreaterThan(0);
  await chips.getByRole('radio', { name: 'All', exact: true }).press('ArrowRight');
  await expect(chips.getByRole('radio', { name: 'Fragrances' })).toBeChecked();
  await expect(page.locator('.vv-section')).toHaveCount(1);
  expect(await row.evaluate((el) => el.scrollLeft)).toBe(x);
  await chips.getByRole('radio', { name: 'Makeup' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('radio', { name: 'Vault' }).click();
  await expect(chips.getByRole('radio', { name: 'All', exact: true })).toBeChecked();
  expect(await row.evaluate((el) => el.scrollLeft)).toBe(x);
});

test('each rapid arrow press advances one pack', async ({ page }) => {
  await page.goto(packs);
  const boxes = page.locator('.pk-box-btn');
  await boxes.first().focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(boxes.nth(3)).toBeFocused();
  await expect(boxes.nth(3)).toHaveAttribute('tabindex', '0');
});

test('Sign in on a slow phone: the sheet is its full height before its code is in', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/AccountStep\.tsx/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(packs);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(gate(page).getByRole('status', { name: 'Loading' })).toBeVisible();
  const before = (await gate(page).boundingBox())!;
  release();
  await expect(gate(page).getByRole('textbox', { name: 'Email' })).toBeVisible();
  const after = (await gate(page).boundingBox())!;
  expect(Math.abs(after.height - before.height), 'the sheet stays put').toBeLessThanOrEqual(24);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`drag dismissal never darkens the backdrop on release (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(packs);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const bar = gate(page).locator('.sheet-bar');
    await bar.waitFor({ state: 'visible' });
    await expect(gate(page).getByRole('textbox', { name: 'Email' })).toBeVisible();
    await gate(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const rect = (await bar.boundingBox())!;
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + (await gate(page).boundingBox())!.height * 0.53, { steps: 8 });
    const dim = page.locator('.sheet-dim');
    const before = await dim.evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(before).toBeCloseTo(0.47, 1);
    // Record from pointerup so even a one-frame flash is caught.
    const samples = await dim.evaluateHandle((el) => {
      const values: number[] = [];
      const read = () => {
        if (!el.isConnected) return;
        values.push(Number(getComputedStyle(el).opacity));
        requestAnimationFrame(read);
      };
      read();
      return values;
    });
    await page.mouse.up();
    await expect(dim).toHaveCount(0);
    expect(Math.max(...(await samples.jsonValue()))).toBeLessThanOrEqual(before + 0.01);
    await samples.dispose();
  });
}

test('the report dialog closes independently of the collector sheet', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'report-motion' }));
  await page.route('**/users/river/collection', (route) => route.fulfill({ json: { items: [], totalValueCents: '0' } }));
  await page.goto('/collection?collector=river');
  const more = page.getByRole('button', { name: 'More', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Report @river?' });
  for (const dismiss of ['Escape', 'Back']) {
    await more.click();
    await page.getByRole('menuitem', { name: 'Report' }).click();
    await expect(dialog.getByRole('button', { name: 'Offensive username' })).toBeFocused();
    if (dismiss === 'Escape') await page.keyboard.press('Escape');
    else await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(more).toBeFocused();
  }
});
