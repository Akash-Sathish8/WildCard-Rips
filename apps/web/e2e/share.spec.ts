/**
 * Share a pull: a picture or a short clip of the item, its pack and its rarity, with a link back to
 * that pack. Nothing private goes with it, and nothing is sent before a tap.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { WEB_URL } from './env';
import { createUser, deposit, signIn } from './support/backend';

const PACK = { slug: 'her-niche-reserve', name: 'Ace' };

type Sent = { text?: string; url?: string; title?: string; files: { name: string; type: string; size: number }[] };

/** A phone's share sheet, noting what it was handed. */
const phoneShare = (page: Page) =>
  page.addInitScript(() => {
    const sent: unknown[] = ((window as unknown as { sent: unknown[] }).sent = []);
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', {
      value: async (d: ShareData) => void sent.push({ ...d, files: (d.files ?? []).map((f) => ({ name: f.name, type: f.type, size: f.size })) }),
    });
  });
const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: Sent[] }).sent);

/** A browser that can't record a canvas (GitHub's WebKit, older Safari). */
const noClips = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(window, 'MediaRecorder', { value: undefined, configurable: true });
  });

/** One that can: its own recorder where it has one, else a stand-in that hands back a clip-sized file. */
const withClips = (page: Page) =>
  page.addInitScript(() => {
    const types = ['video/mp4', 'video/webm'];
    if (typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && types.some((t) => MediaRecorder.isTypeSupported(t))) return;
    class StandIn {
      static isTypeSupported = (t: string) => t.startsWith('video/mp4');
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        setTimeout(() => {
          this.ondataavailable?.({ data: new Blob([new Uint8Array(50_000)]) });
          this.onstop?.();
        });
      }
    }
    Object.defineProperty(window, 'MediaRecorder', { value: StandIn, configurable: true });
    Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', { value: () => ({ getTracks: () => [] }), configurable: true });
  });

const BOTTLE = readFileSync(new URL('./fixtures/bottle.webp', import.meta.url));

/** The seeded items have no photo; a real pull always does. */
async function photographed(page: Page) {
  await page.route(`${WEB_URL}/__e2e_photos/**`, (r) => r.fulfill({ contentType: 'image/webp', body: BOTTLE }));
  await page.route(/\/packs\/[^/]+\/purchase$/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const res = await route.fetch();
    const body = await res.json();
    if (body.pull) body.pull.item.imageUrl = `${WEB_URL}/__e2e_photos/pull.webp`;
    await route.fulfill({ response: res, json: body });
  });
}

/** `still`: with Reduce Motion the opening ends by itself, so soon that Skip can go before it's tapped. */
async function pulled(page: Page, { still = false } = {}) {
  await photographed(page);
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  if (!still) await stage.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeVisible();
  await stage.getByRole('button', { name: 'Share this pull' }).click();
  const sheet = page.getByRole('dialog', { name: 'Share this pull' });
  await expect(sheet).toBeVisible();
  return { stage, sheet };
}

test('the picture and the clip go out with a link to the pack, and nothing about the player', async ({ page, context }) => {
  const user = createUser({ tag: 'share' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await phoneShare(page);
  await withClips(page);
  const { stage, sheet } = await pulled(page);

  await sheet.getByRole('radio', { name: 'Image' }).click();
  await expect(sheet.getByRole('button', { name: 'Share', exact: true })).toBeEnabled();
  expect(await sent(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect.poll(async () => (await sent(page)).length).toBe(1);

  await sheet.getByRole('radio', { name: 'Clip' }).click();
  // It plays through once first.
  await expect(sheet.getByRole('button', { name: 'Share', exact: true })).toBeEnabled({ timeout: 20_000 });
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect.poll(async () => (await sent(page)).length).toBe(2);
  expect((await sent(page)).map((x) => x.files[0]!.name)).toEqual(['wildcard-pull.png', expect.stringMatching(/\.(mp4|webm)$/)]);
  for (const s of await sent(page)) {
    expect(s.text).toMatch(/^I pulled .+ \((Common|Uncommon|Rare|Epic|Legendary)\) from the Ace pack\. https:\/\/ripwildcard\.com\/packs\/her-niche-reserve$/);
    expect(s.files).toHaveLength(1);
    expect(s.files[0]!.name).toMatch(/^wildcard-pull\.(png|mp4|webm)$/);
    expect(s.files[0]!.size).toBeGreaterThan(20_000);
    const said = JSON.stringify(s);
    for (const secret of [user.email, user.email.split('@')[0]!, 'Avery', 'Tester', 'Franklin', '$', '/u/']) expect(said).not.toContain(secret);
  }

  // S sells and K keeps on the panel underneath: not while this is open. Escape closes only this.
  await page.keyboard.press('s');
  await page.keyboard.press('k');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  // The opening is still there, and not on its way out: the choice can still be made.
  await expect(stage).not.toHaveClass(/leaving/);
  await page.keyboard.press('p');
  const ship = page.getByRole('dialog').last();
  await expect(ship).not.toHaveAccessibleName(`Opening ${PACK.name}`);
  await page.keyboard.press('Escape');
  await expect(ship).toHaveAccessibleName(`Opening ${PACK.name}`);
  await expect(stage).not.toHaveClass(/leaving/);
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();
});

test('a phone that can’t record a clip still shares the picture', async ({ page, context }) => {
  const user = createUser({ tag: 'share-still' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await phoneShare(page);
  await noClips(page);
  const { sheet } = await pulled(page);
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect.poll(async () => (await sent(page)).length).toBe(1);
  expect((await sent(page))[0]!.files).toEqual([expect.objectContaining({ name: 'wildcard-pull.png', type: 'image/png' })]);
  expect((await sent(page))[0]!.text).toContain('https://ripwildcard.com/packs/her-niche-reserve');
  await expect(sheet.getByRole('radio')).toHaveCount(0);
});

test('where nothing can be shared or saved, it says so and never claims it did', async ({ page, context }) => {
  // Instagram's own browser on Android: no share sheet, downloads ignored, and here no clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 Instagram 350.0' });
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'canShare', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) } });
  });
  const user = createUser({ tag: 'share-in-app' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await noClips(page);
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  const { sheet } = await pulled(page);
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(sheet.getByRole('status')).toHaveText('Can’t share from here. Open the site in your browser.');
  await sheet.getByRole('button', { name: 'Copy link to this pack' }).click();
  await expect(sheet.getByRole('status')).toHaveText('Can’t share from here. Open the site in your browser.');
  expect(downloaded).toBe(false);
});

test('a computer saves it; Reduce Motion starts on the still picture', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'canShare', { value: undefined });
  });
  const user = createUser({ tag: 'share-save' });
  await deposit(user, 1_000);
  await signIn(context, user);
  const { sheet } = await pulled(page, { still: true });
  await expect(sheet.locator('canvas')).toHaveCount(0);
  const saved = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Save image' }).click();
  expect((await saved).suggestedFilename()).toBe('wildcard-pull.png');
  await expect(sheet.getByRole('status')).toHaveText('Saved.');
});
