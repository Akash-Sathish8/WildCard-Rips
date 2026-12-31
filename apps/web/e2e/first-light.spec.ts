/**
 * First Light, the vault opened by hand: hold the door, let go, and find the pull with the light.
 * Driven here with a real pointer and the real API. What the light may and may not give away is
 * pinned in test/firstLight.test.ts.
 *
 * Off by default (features/vault/flags.ts); the opening players get is vault-opening.spec.ts. To run these:
 *   VITE_VAULT_LIGHT=1 pnpm --filter @rip/web e2e e2e/first-light.spec.ts
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { openTab } from './support/ui';

test.skip(process.env.VITE_VAULT_LIGHT !== '1', 'First Light is off');

const PACK = { slug: 'her-niche-reserve', name: 'Ace' };

/**
 * `pressing`: the test's own press comes next. Left alone for four seconds the door opens by itself, and
 * on a busy machine the press took longer to arrive (2026-12-28). So the page draws nothing until it
 * does: time a player saw nothing in isn't counted as theirs (VaultOpening's LONGEST_LOOK).
 */
async function rip(page: Page, { pressing = false } = {}): Promise<{ stage: Locator; vault: Locator; cue: Locator; middle: { x: number; y: number } }> {
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const vault = stage.locator('.vault-stage');
  // One trip to the page, not three: left alone for four seconds the door opens by itself, and on a
  // busy machine the checks used those up before the press.
  const middle = await page.evaluate(async (pressing) => {
    for (;;) {
      const door = document.querySelector('.vault-stage .vault-door')?.getBoundingClientRect();
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (door?.width && (still || document.querySelector('.vault-cue .on')?.textContent === 'Hold')) {
        if (pressing) {
          const { requestAnimationFrame: draw, cancelAnimationFrame: cancel } = window;
          const held = new Map<number, FrameRequestCallback>();
          const drawn = new Map<number, number>();
          let n = 0;
          let holding = true;
          window.requestAnimationFrame = (frame) => (holding ? (held.set(--n, frame), n) : draw(frame));
          // The opening starts its loop again when the purchase answers: the old one must not come back too.
          window.cancelAnimationFrame = (id) => (id < 0 ? held.delete(id) || cancel(drawn.get(id) ?? 0) : cancel(id));
          const go = () => {
            holding = false;
            for (const [id, frame] of held) drawn.set(id, draw(frame));
            held.clear();
          };
          addEventListener('pointerdown', go, { once: true, capture: true });
          addEventListener('keydown', go, { once: true, capture: true });
        }
        return { x: door.x + door.width / 2, y: door.y + door.height / 2 };
      }
      await new Promise(requestAnimationFrame);
    }
  }, pressing);
  return { stage, vault, cue: stage.locator('.vault-cue .on'), middle };
}
const lit = (stage: Locator) => stage.getByRole('img', { name: /^Vault open\./ });
const offered = (stage: Locator) => stage.getByRole('button', { name: /^Sell back \$/ });

test.beforeEach(async ({ context }) => {
  const user = createUser({ tag: 'light' });
  await deposit(user, 1_000);
  await signIn(context, user);
});

test('hold, let go, look: the hand opens it', async ({ page }) => {
  const { stage, cue, middle } = await rip(page, { pressing: true });
  await page.mouse.move(middle.x + 40, middle.y + 60);
  await page.mouse.down();
  // Armed: it says so, and waits for as long as it is held (up to its limit).
  await expect(cue).toHaveText('Let go');
  await expect(stage.locator('.vault-bottle')).toBeHidden();
  await page.mouse.up();
  await expect(cue).toHaveText('Move the light');
  await expect(lit(stage)).toHaveCount(0);
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    await page.mouse.move(middle.x - 80 * Math.cos(u * Math.PI * 4), middle.y + 130 - 250 * u);
    await page.waitForTimeout(40);
  }
  await expect(lit(stage)).toBeVisible();
  await expect(offered(stage)).toBeVisible();
  await expect(stage.getByRole('button', { name: 'Skip', exact: true })).toHaveCount(0);
});

test('the first two packs of a visit are shown how; the third goes quicker', async ({ page }) => {
  await page.goto(`/packs/${PACK.slug}`);
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  // Every word it says, as it says it: a look now and then could miss one.
  await page.evaluate(() => {
    const said: string[] = ((window as unknown as { said: string[] }).said = []);
    new MutationObserver(() => {
      const word = document.querySelector('.vault-cue .on')?.textContent;
      if (word && said.at(-1) !== word) said.push(word);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  // Left alone, it opens by itself, and says to move the light only to someone still learning.
  for (const shown of [true, true, false]) {
    await page.evaluate(() => ((window as unknown as { said: string[] }).said.length = 0));
    await page.getByRole('button', { name: 'Rip pack' }).click();
    await expect(offered(stage)).toBeVisible({ timeout: 40_000 });
    const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
    expect(said).toEqual(shown ? ['Hold', 'Move the light'] : ['Hold']);
    await stage.getByRole('button', { name: /^Keep/ }).click();
    await stage.getByRole('button', { name: 'Done' }).click();
    await expect(stage).toHaveCount(0);
  }
});

test('a phone that freezes mid-hold still gets to let go', async ({ page }) => {
  const { stage, cue, middle } = await rip(page, { pressing: true });
  await page.mouse.move(middle.x + 40, middle.y + 60);
  await page.mouse.down();
  await expect(cue).toHaveText('Let go');
  // Longer than the hold's own limit, with nothing drawn: none of it was the player's time.
  await page.evaluate(() => {
    const until = performance.now() + 8_000;
    while (performance.now() < until);
  });
  await page.waitForTimeout(300);
  await expect(cue).toHaveText('Let go');
  await page.mouse.up();
  await expect(cue).toHaveText('Move the light');
  await expect(offered(stage)).toBeVisible({ timeout: 40_000 });
});

test('left alone, it opens by itself, and finding the pull is felt', async ({ page }) => {
  await page.addInitScript(() => {
    const felt: unknown[] = ((window as unknown as { felt: unknown[] }).felt = []);
    navigator.vibrate = (p) => felt.push(p) > 0;
  });
  const { stage } = await rip(page);
  await expect(lit(stage)).toBeVisible({ timeout: 40_000 });
  await expect(offered(stage)).toBeVisible();
  // After the blast (the only pattern with a 400ms rumble): the first step up once, or for a common,
  // which has none, its reveal.
  const felt = await page.evaluate(() => (window as unknown as { felt: (number | number[])[] }).felt);
  const blast = felt.findIndex((p) => Array.isArray(p) && p.includes(400));
  expect(blast).toBeGreaterThan(-1);
  const common = /, Common/.test((await lit(stage).getAttribute('aria-label'))!);
  const steps = felt.slice(blast + 1).filter((p) => (common ? Array.isArray(p) && p.length === 1 && p[0] === 22 : p === 14));
  expect(steps).toHaveLength(1);
});

test('a mouse that goes still lets the light search by itself', async ({ page }) => {
  const { stage, cue, middle } = await rip(page, { pressing: true });
  await page.mouse.move(middle.x + 40, middle.y + 60);
  await page.mouse.down();
  await expect(cue).toHaveText('Let go');
  await page.mouse.up();
  await expect(cue).toHaveText('Move the light');
  const from = Date.now();
  await expect(cue).toHaveCount(0, { timeout: 15_000 });
  // Well before the limit that ends every search (7s).
  expect(Date.now() - from).toBeLessThan(6_000);
  await expect(lit(stage)).toBeVisible();
});

test('a light held in a far corner still ends in the pull', async ({ page }) => {
  const { stage, cue, middle } = await rip(page, { pressing: true });
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await expect(cue).toHaveText('Let go');
  await page.mouse.up();
  await expect(cue).toHaveText('Move the light');
  await page.mouse.move(4, 4);
  await page.mouse.down();
  await expect(lit(stage)).toBeVisible({ timeout: 25_000 });
  await page.mouse.up();
  await expect(offered(stage)).toBeVisible();
});

test('the space bar is a finger on the door; Enter goes straight to the pull', async ({ page }) => {
  const { stage, cue } = await rip(page, { pressing: true });
  await page.keyboard.down('Space');
  await expect(cue).toHaveText('Let go');
  await page.keyboard.up('Space');
  await expect(cue).toHaveText('Move the light');
  await page.keyboard.press('Enter');
  await expect(lit(stage)).toBeVisible();
  await expect(offered(stage)).toBeVisible();
});

test('skipped before it is touched, it stays skipped', async ({ page }) => {
  const { stage, cue } = await rip(page);
  await stage.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(offered(stage)).toBeVisible();
  // Past the point where an untouched door would have been pressed for them.
  await page.waitForTimeout(4_500);
  await expect(cue).toHaveCount(0);
  await expect(stage.locator('.vault-door')).toBeHidden();
  await expect(stage.locator('.vault-bottle')).toBeVisible();
});

test('held through a purchase that is refused, the door stays shut and says why', async ({ page }) => {
  // Refused once the door is held: timed from the purchase, a busy machine heard no before it had drawn "Hold".
  let held = () => {};
  const pressed = new Promise<void>((r) => (held = r));
  await page.route('**/purchase', async (route) => {
    await pressed;
    await new Promise((r) => setTimeout(r, 1_000));
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"x"}}' });
  });
  const { stage, cue, middle } = await rip(page, { pressing: true });
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  held();
  await expect(stage.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.mouse.up();
  await expect(cue).toHaveCount(0);
  await expect(stage.getByRole('button', { name: 'Skip', exact: true })).toHaveCount(0);
  await expect(stage.locator('.vault-door')).toBeVisible();
  // And it opens on the next try, by hand again.
  await page.unroute('**/purchase');
  await stage.getByRole('button', { name: 'Try again' }).click();
  await expect(cue).toHaveText('Hold');
  await stage.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(offered(stage)).toBeVisible();
});

test('Reduce Motion: nothing to hold, the pull comes in still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { stage } = await rip(page);
  await expect(stage.locator('.vault-cue')).toHaveCount(0);
  await expect(lit(stage)).toBeVisible();
  await expect(offered(stage)).toBeVisible();
});

test('several in a row: one tap keeps this one and opens the next, quicker', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 844 });
  const { stage, cue } = await rip(page);
  await stage.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(offered(stage)).toBeVisible();
  const bought = page.waitForResponse((r) => r.url().endsWith('/purchase'));
  await stage.getByRole('button', { name: 'Rip another, keep this' }).click();
  expect((await bought).status()).toBe(200);
  await expect(cue).toHaveText('Hold');
  // By the clock of someone who taps through: well under the first one's.
  await page.keyboard.press('Space');
  const from = Date.now();
  await expect(stage.locator('.vault-door')).toBeHidden({ timeout: 10_000 });
  expect(Date.now() - from).toBeLessThan(4_000);
  // This late, a tap on Skip races the end of the opening: let it end by itself.
  await expect(offered(stage)).toBeVisible({ timeout: 10_000 });
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();
  await expect(stage.locator('.vault-settled.kept')).toBeVisible();
  await stage.getByRole('button', { name: 'Done', exact: true }).click();
  // Both are there: nothing opened in a hurry is lost.
  // By the app's own way there: a page load cut in on the opening's own step back as it closed.
  await expect(stage).toBeHidden();
  await openTab(page, 'Collection');
  await expect(page.getByRole('main')).toContainText('2');
});
