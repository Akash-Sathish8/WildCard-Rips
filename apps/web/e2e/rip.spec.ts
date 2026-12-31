/**
 * Journey 3: rip three packs. Each time: open, skip the vault once the pull is in (Skip on a
 * phone, Enter on desktop), then the decision panel. Keep → the bottle is in the collection.
 * Rip another → Sell back → the balance goes up by the offer. Rip another → Ship it → the
 * address (first shipment), the fee, Ship it → Profile > Shipments lists it.
 */
import { expect, test, type Page, type Response } from '@playwright/test';
import { apiCall, createUser, deposit, signIn } from './support/backend';
import { openTab } from './support/ui';
import { formatUsd } from './support/money';

/**
 * The $250 Perfumes pack ("Ace"). Not the $15 minis: their pools put a fifth of the weight on one
 * cheap bottle, so the seeded pack leaves its EV band (and pauses itself) after a few pulls.
 */
const PACK = { slug: 'her-niche-reserve', name: 'Ace', price: 25_000 };

interface Pull {
  id: string;
  fmvAtRevealCents: string;
  item: { display: { fullLabel: string }; fmvCents: string };
  buyback: { available: boolean; offerCents: string };
}

const purchased = (page: Page) =>
  page.waitForResponse((r) => r.url().includes('/purchase') && r.request().method() === 'POST');

/**
 * The vault opening for one pull: the purchase answers, Skip appears (there is something to skip
 * to), and pressing it (Enter on desktop) goes straight to the pull and the decision panel rises
 * with the offer. Opening it by hand is e2e/first-light.spec.ts.
 */
async function openAndSkip(page: Page, isPhone: boolean, purchase: Promise<Response>): Promise<{ pull: Pull; balance: number }> {
  const res = await purchase;
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { pull: Pull; balanceCents: string };
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const skip = stage.getByRole('button', { name: 'Skip', exact: true });
  await expect(skip).toBeVisible();
  const sell = stage.getByRole('button', { name: new RegExp(`^Sell back ${formatUsd(BigInt(body.pull.buyback.offerCents)).replace(/[$.,]/g, '\\$&')} `) });
  if (isPhone) await skip.tap();
  else await page.keyboard.press('Enter');
  await expect(stage.getByRole('img', { name: /^Vault open\./ })).toHaveAccessibleName(new RegExp(escape(body.pull.item.display.fullLabel)));
  await expect(sell).toBeVisible();
  await expect(stage.getByText('Retail value', { exact: true })).toBeVisible();
  return { pull: body.pull, balance: Number(body.balanceCents) };
}

test('keep, sell and ship three pulls', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'rip' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();

  // 1. Rip pack → Keep.
  let purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const first = await openAndSkip(page, isPhone, purchase);
  expect(first.balance).toBe(100_000 - PACK.price);
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();
  await expect(stage.getByText('Sell it back later, at a lower offer.')).toBeVisible();
  // The kept bottle stays on the stage (iphone-02: it dropped out of sight and read as vanished).
  await page.waitForTimeout(1200);
  const kept = await stage.locator('.vault-bottle').evaluate((e) => ({ v: getComputedStyle(e).visibility, o: Number(getComputedStyle(e).opacity) }));
  expect(kept.v).toBe('visible');
  expect(kept.o).toBeGreaterThan(0.9);

  // 2. Rip another → Sell back: the balance goes up by exactly the offer.
  purchase = purchased(page);
  await stage.getByRole('button', { name: `Rip another · ${formatUsd(BigInt(PACK.price), true)}` }).click();
  const second = await openAndSkip(page, isPhone, purchase);
  expect(second.balance).toBe(first.balance - PACK.price);
  // What a screen reader reads: "Balance" then the amount (an aria-label on a span is skipped).
  const pill = stage.locator('.rip-pill');
  // The reveal is said aloud: its live region sits outside the role="img" stage (whose insides
  // screen readers skip).
  await expect(page.locator('p[aria-live="polite"]').filter({ hasText: /^Vault open\. / })).toHaveCount(1);
  await expect(page.locator('[role="img"] [aria-live]')).toHaveCount(0);
  await expect(pill).toHaveText(`Balance ${formatUsd(BigInt(second.balance))}`);
  const offer = Number(second.pull.buyback.offerCents);
  const sold = page.waitForResponse((r) => r.url().endsWith(`/pulls/${second.pull.id}/sell`));
  await stage.getByRole('button', { name: /^Sell back \$/ }).click();
  expect((await sold).status()).toBe(200);
  await expect(stage.getByText(`Sold back for ${formatUsd(BigInt(offer))}`)).toBeVisible();
  await expect(stage.getByText('Added to your balance.')).toBeVisible();
  // The tapped button is gone; focus (and the screen reader) lands on what happened.
  await expect(stage.getByText(`Sold back for ${formatUsd(BigInt(offer))}`)).toBeFocused();
  const afterSale = second.balance + offer;
  await expect(pill).toHaveText(`Balance ${formatUsd(BigInt(afterSale))}`);

  // 3. Rip another → Ship it: the home address the deposit asked for, in the legal name given with
  // it (no second ask for a name, 2026-12-15), then the fee, then Ship it.
  purchase = purchased(page);
  await stage.getByRole('button', { name: /^Rip another/ }).click();
  const third = await openAndSkip(page, isPhone, purchase);
  await stage.getByRole('button', { name: /^Ship it/ }).click();
  const ship = page.getByRole('dialog', { name: 'Ship to me' });

  // $9.99 from the balance, whatever the bottle is worth: nothing ships free.
  const fee = 999;
  await expect(ship.getByText('Ship to', { exact: true })).toBeVisible();
  await expect(ship.getByText('Avery Tester')).toBeVisible();
  await expect(ship.getByText('1 Franklin St, Chapel Hill, NC 27514')).toBeVisible();
  await expect(ship.getByText('$9.99', { exact: true })).toBeVisible();
  await expect(ship.getByText('Paid from your balance. Ground shipping.')).toBeVisible();
  const shipped = page.waitForResponse((r) => r.url().endsWith(`/pulls/${third.pull.id}/ship`));
  await ship.getByRole('button', { name: 'Ship it' }).click();
  expect((await shipped).status()).toBe(200);
  await expect(ship.getByRole('status')).toContainText('On its way soon');
  await expect(ship.getByRole('status')).toContainText('Find it under Profile, Shipments.');
  await ship.getByRole('button', { name: 'Done' }).last().click();
  // The sheet animates away, then leaves the page (hidden from assistive tech while it goes).
  await expect(page.getByRole('dialog', { name: 'Ship to me', includeHidden: true })).toHaveCount(0);
  await expect(stage.getByText('On its way soon')).toBeVisible();
  await expect(pill).toHaveText(`Balance ${formatUsd(BigInt(third.balance - fee))}`);
  await stage.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(stage).toBeHidden();

  // The kept bottle is in the collection (the sold and shipped ones aren't).
  await openTab(page, 'Collection');
  await expect(page.getByRole('button', { name: new RegExp(`^${escape(first.pull.item.display.fullLabel)}, `) })).toBeVisible();
  if (second.pull.item.display.fullLabel !== first.pull.item.display.fullLabel) {
    await expect(page.getByRole('button', { name: new RegExp(`^${escape(second.pull.item.display.fullLabel)}, `) })).toHaveCount(0);
  }

  // Profile > Shipments has the shipment, getting ready, to that address.
  await openTab(page, 'Profile');
  await page.getByRole('link', { name: /Shipments/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shipments' })).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Getting ready' });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.shipment-title')).toHaveText(third.pull.item.display.fullLabel);
  await expect(row).toContainText('1 Franklin St, Chapel Hill, NC 27514');

  // And the wallet shows the money moves.
  await openTab(page, 'Wallet');
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText(formatUsd(BigInt(third.balance - fee)));
  const activity = page.getByRole('region', { name: 'Activity' });
  // Pack purchases lead with the pack: "<Pack> pack".
  await expect(activity.getByText(/^\S.* pack$/)).toHaveCount(3);
  await expect(activity.getByText('Sell-back')).toHaveCount(1);
  await expect(activity.getByRole('button', { name: /^Shipping .* -\$9\.99$/ })).toHaveCount(1);
});

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A rip sends the price and the versions of the odds and the offer the pack page showed. When the
 * pack moved since (here the request is made to carry an offer the server no longer has), the rip
 * is refused with nothing charged, says so, and the only way on is back to the pack, reloaded.
 */
test('a rip on terms that moved is refused, charges nothing, and goes back to the reloaded pack', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'rip-moved' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();

  const sent: Record<string, string>[] = [];
  await page.route('**/purchase', async (route) => {
    const body = route.request().postDataJSON() as Record<string, string>;
    sent.push(body);
    await route.continue({ postData: JSON.stringify({ ...body, expectedOfferVersion: 'f'.repeat(64) }) });
  });
  let purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const refused = await purchase;
  expect(refused.status()).toBe(409);
  expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('ODDS_CHANGED');
  // What the page showed went with the request: the price and both versions.
  expect(sent[0]!.expectedPriceCents).toBe(String(PACK.price));
  expect(sent[0]!.expectedOddsVersion).toMatch(/^[0-9a-f]{64}$/);
  expect(sent[0]!.expectedOfferVersion).toMatch(/^[0-9a-f]{64}$/);

  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await expect(stage.getByRole('alert')).toContainText('This pack just changed. Check it and open again.');
  await expect(stage.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  // Nothing was charged and nothing was pulled.
  const wallet = await apiCall<{ balanceCents: string }>(user, 'GET', '/wallet');
  expect(wallet.balanceCents).toBe('100000');
  expect((await apiCall<{ pulls: unknown[] }>(user, 'GET', '/pulls?limit=5')).pulls).toHaveLength(0);

  // Back to pack asks for the pack again, as this account (past any shared copy).
  await page.unroute('**/purchase');
  const reloaded = page.waitForResponse((r) => /\/packs\/[^/?]+$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET');
  await stage.getByRole('button', { name: 'Back to pack' }).click();
  expect((await reloaded).status()).toBe(200);
  await expect(stage).toBeHidden();

  // The reloaded pack rips, once, at its price.
  purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const bought = await openAndSkip(page, isPhone, purchase);
  expect(bought.balance).toBe(100_000 - PACK.price);
});

test('sound off creates no AudioContext and fetches no sound files', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'sound-off' });
  await deposit(user, 500);
  await signIn(context, user);

  await page.addInitScript(() => {
    localStorage.setItem('rip.sound', '0');
    const win = window as unknown as { __audioCreated?: number; AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    win.__audioCreated = 0;
    const wrap = (Ctor: typeof AudioContext | undefined) =>
      Ctor
        ? new Proxy(Ctor, {
            construct(target, args, newTarget) {
              win.__audioCreated = (win.__audioCreated ?? 0) + 1;
              return Reflect.construct(target, args, newTarget);
            },
          })
        : undefined;
    if (win.AudioContext) win.AudioContext = wrap(win.AudioContext);
    if (win.webkitAudioContext) win.webkitAudioContext = wrap(win.webkitAudioContext);
  });

  const soundFetches: string[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/sounds/')) soundFetches.push(req.url());
  });

  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();
  const purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await openAndSkip(page, isPhone, purchase);

  const created = await page.evaluate(() => (window as unknown as { __audioCreated?: number }).__audioCreated ?? 0);
  expect(created).toBe(0);
  expect(soundFetches).toEqual([]);
});

test('reveal focuses the result heading so two quick Enters after Skip never sell, keep, or ship', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'reveal-focus' });
  await deposit(user, 500);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();

  const actions: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && /\/pulls\/[^/]+\/(sell|vault)$|\/shipments$/.test(req.url())) actions.push(req.url());
  });

  const purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const res = await purchase;
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { pull: Pull };

  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const skip = stage.getByRole('button', { name: 'Skip', exact: true });
  await expect(skip).toBeVisible();

  if (isPhone) await skip.tap();
  else await page.keyboard.press('Enter');

  // Two quick Enters (~120 ms apart) right after Skip must not sell, keep, or ship the pull.
  await page.waitForTimeout(120);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(120);
  await page.keyboard.press('Enter');

  const heading = stage.locator('h2.decision-title');
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();

  const retail = formatUsd(BigInt(body.pull.fmvAtRevealCents));
  const offer = formatUsd(BigInt(body.pull.buyback.offerCents));
  const live = stage.locator('p[aria-live="polite"]');
  await expect(live).toContainText(`Retail value ${retail}.`);
  if (body.pull.buyback.available) await expect(live).toContainText(`Sell back ${offer}.`);

  await page.waitForTimeout(300);
  expect(actions).toEqual([]);
});

test('unskipped reveal announces value and offer only after the visible count-up finishes and clears on Rip another', async ({ page, context }) => {
  const user = createUser({ tag: 'reveal-order' });
  await deposit(user, 600);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();

  const purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const res = await purchase;
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { pull: Pull };

  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const live = stage.locator('p[aria-live="polite"]');
  await expect(live).toHaveText('');

  await page.evaluate(() => {
    const el = document.querySelector('[role="dialog"] p[aria-live="polite"]');
    const win = window as unknown as { __announcements?: { text: string; shown: string }[] };
    win.__announcements = [];
    if (!el) return;
    const mo = new MutationObserver(() => {
      const text = (el.textContent ?? '').trim();
      const shown = document.querySelector('[role="dialog"] .decision-amount-run')?.textContent?.trim() ?? '';
      if (text) win.__announcements!.push({ text, shown });
    });
    mo.observe(el, { childList: true, characterData: true, subtree: true });
  });

  // Unskipped: wait for the opening and count-up to finish on their own.
  const retail = formatUsd(BigInt(body.pull.fmvAtRevealCents));
  const offer = formatUsd(BigInt(body.pull.buyback.offerCents));
  await expect(live).toContainText(`Retail value ${retail}.`, { timeout: 25_000 });
  if (body.pull.buyback.available) await expect(live).toContainText(`Sell back ${offer}.`);

  await page.waitForTimeout(300);
  const announcements = await page.evaluate(() => (window as unknown as { __announcements?: { text: string; shown: string }[] }).__announcements ?? []);
  expect(announcements).toHaveLength(1);
  // The visible counter had already finished counting up when the live region spoke.
  expect(announcements[0]!.shown).toBe(retail);

  // Rip another clears the live region before the next reveal.
  await stage.getByRole('button', { name: 'Rip another, keep this' }).click();
  await expect(live).toHaveText('');
});

test('chaining Rip another during count-up drops the outgoing pull announcement', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'reveal-chain-drop' });
  await deposit(user, 600);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();

  const firstPurchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const firstRes = await firstPurchase;
  expect(firstRes.status()).toBe(200);
  const firstBody = (await firstRes.json()) as { pull: Pull };

  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const skip = stage.getByRole('button', { name: 'Skip', exact: true });
  await expect(skip).toBeVisible();

  await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"]');
    const win = window as unknown as { __chainLive?: { text: string; at: number }[] };
    win.__chainLive = [];
    if (!dlg) return;
    const mo = new MutationObserver(() => {
      const text = (dlg.querySelector('p[aria-live="polite"]')?.textContent ?? '').trim();
      if (text && win.__chainLive![win.__chainLive!.length - 1]?.text !== text) {
        win.__chainLive!.push({ text, at: performance.now() });
      }
    });
    mo.observe(dlg, { childList: true, characterData: true, subtree: true });
  });

  // Tap "Rip another, keep this" near the end of the count-up (at >= 75% of the final value,
  // before live speaks) while /vault has realistic mobile latency so the outgoing panel's count-up
  // reaches 100% during chaining.
  await page.route(/\/pulls\/[^/]+\/vault$/, async (route) => {
    await new Promise((r) => setTimeout(r, 350));
    await route.continue();
  });
  const firstRetail = formatUsd(BigInt(firstBody.pull.fmvAtRevealCents));
  const firstRetailDollars = Number(firstBody.pull.fmvAtRevealCents) / 100;
  const secondPurchase = purchased(page);
  // Watching from before Skip: on a slow machine a watch started after it can find the count-up over.
  const clicked = page.evaluate(
    ({ retail, threshold }) =>
      new Promise<number>((resolve, reject) => {
        const deadline = performance.now() + 15_000;
        const step = () => {
          const txt = document.querySelector('[role="dialog"] .decision-amount-run')?.textContent?.trim() ?? '';
          const parsed = Number(txt.replace(/[^0-9.]/g, ''));
          const btn = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
            (b) => b.textContent?.trim() === 'Rip another, keep this',
          );
          if (btn && txt !== '' && txt !== retail && parsed >= threshold) {
            const liveText = (document.querySelector('[role="dialog"] p[aria-live="polite"]')?.textContent ?? '').trim();
            if (liveText !== '') {
              reject(new Error(`live region spoke before click: ${liveText}`));
              return;
            }
            btn.click();
            resolve(performance.now());
            return;
          }
          if (performance.now() > deadline) {
            reject(new Error(`count-up never reached near-end state (last: ${txt})`));
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    { retail: firstRetail, threshold: firstRetailDollars * 0.75 },
  );
  if (isPhone) await skip.tap();
  else await page.keyboard.press('Enter');
  const clickedAt = await clicked;
  expect(clickedAt).toBeGreaterThan(0);
  const secondRes = await secondPurchase;
  expect(secondRes.status()).toBe(200);

  // Give the outgoing panel's count-up time to have finished if it hadn't been suppressed.
  await page.waitForTimeout(900);
  const spoken = await page.evaluate(() => (window as unknown as { __chainLive?: { text: string; at: number }[] }).__chainLive ?? []);
  // No announcement for the outgoing pull should fire after chaining starts.
  expect(spoken.filter((s) => s.at >= clickedAt && s.text.includes(firstRetail))).toEqual([]);
});

test('Reduce Motion toggled mid-count-up sets final visible value, and Reduce Motion from start waits for panel opacity', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'reveal-reduced' });
  await deposit(user, 600);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();

  // Part A: toggle Reduce Motion ON right after Skip while the counter is still at $0.00.
  let purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  let res = await purchase;
  expect(res.status()).toBe(200);
  let body = (await res.json()) as { pull: Pull };

  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const skip = stage.getByRole('button', { name: 'Skip', exact: true });
  await expect(skip).toBeVisible();
  if (isPhone) await skip.tap();
  else await page.keyboard.press('Enter');

  const counter = stage.locator('.decision-amount-run');
  await expect(counter).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });

  const firstRetail = formatUsd(BigInt(body.pull.fmvAtRevealCents));
  const live = stage.locator('p[aria-live="polite"]');
  await expect(live).toContainText(`Retail value ${firstRetail}.`);
  await expect(counter).toHaveText(firstRetail);

  // Part B: with Reduce Motion on from the start, wait until .rip-panel is visible (opacity >= 0.99) before announcing.
  purchase = purchased(page);
  await stage.getByRole('button', { name: 'Rip another, keep this' }).click();
  res = await purchase;
  expect(res.status()).toBe(200);
  body = (await res.json()) as { pull: Pull };

  await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"]');
    const win = window as unknown as { __rmEvents?: { text: string; opacity: number; shown: string }[] };
    win.__rmEvents = [];
    if (!dlg) return;
    const mo = new MutationObserver(() => {
      const text = (dlg.querySelector('p[aria-live="polite"]')?.textContent ?? '').trim();
      if (!text) return;
      const panel = dlg.querySelector<HTMLElement>('.rip-panel');
      const opacity = panel ? parseFloat(getComputedStyle(panel).opacity) : 0;
      const shown = dlg.querySelector('.decision-amount-run')?.textContent?.trim() ?? '';
      if (win.__rmEvents![win.__rmEvents!.length - 1]?.text !== text) win.__rmEvents!.push({ text, opacity, shown });
    });
    mo.observe(dlg, { childList: true, characterData: true, subtree: true });
  });

  await expect(skip).toBeVisible();
  if (isPhone) await skip.tap();
  else await page.keyboard.press('Enter');

  const secondRetail = formatUsd(BigInt(body.pull.fmvAtRevealCents));
  await expect(live).toContainText(`Retail value ${secondRetail}.`);
  const events = await page.evaluate(() => (window as unknown as { __rmEvents?: { text: string; opacity: number; shown: string }[] }).__rmEvents ?? []);
  expect(events).toHaveLength(1);
  expect(events[0]!.shown).toBe(secondRetail);
  expect(events[0]!.opacity).toBeGreaterThanOrEqual(0.99);
});

test('a keep that fails says the prize after all, once; Reduce Motion going off leaves its value up', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'reveal-held' });
  await deposit(user, 600);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  const purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const { pull } = (await (await purchase).json()) as { pull: Pull };
  const retail = formatUsd(BigInt(pull.fmvAtRevealCents));

  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const live = stage.locator('p[aria-live="polite"]');
  const counter = stage.locator('.decision-amount-run');
  const skip = stage.getByRole('button', { name: 'Skip', exact: true });
  await expect(skip).toBeVisible();
  await stage.evaluate((el) => {
    const said: string[] = ((window as unknown as { __said: string[] }).__said = []);
    let last = '';
    new MutationObserver(() => {
      const now = el.querySelector('p[aria-live="polite"]')?.textContent ?? '';
      if (now && now !== last) said.push(now);
      last = now;
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // The keep is refused only once the count-up is over.
  let refuse = () => {};
  const held = new Promise<void>((r) => (refuse = r));
  await page.route(/\/pulls\/[^/]+\/vault$/, async (route) => {
    await held;
    await route.fulfill({ status: 409, json: { error: { code: 'BUSY', message: 'Busy right now. Try again.' } } });
  });
  // Pressed by the page itself the moment it can be: on a slow machine a click from here can land after
  // the count-up, when the prize has rightly been said already.
  const kept = stage.evaluate((el) => new Promise<void>((done) => {
    const press = () => {
      const keep = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Rip another, keep this' && !b.disabled);
      if (!keep) return void requestAnimationFrame(press);
      keep.click();
      done();
    };
    press();
  }));
  if (isPhone) await skip.tap();
  else await page.keyboard.press('Enter');
  await kept;
  await expect(counter).toHaveText(retail);
  await page.waitForTimeout(300);
  await expect(live).toHaveText('');
  refuse();
  await expect(live).toContainText(`Retail value ${retail}.`);

  // On, then off: the figure never runs again, and nothing is said twice.
  const shown = await counter.evaluateHandle((el) => {
    const seen: string[] = [];
    new MutationObserver(() => seen.push(el.textContent ?? '')).observe(el, { childList: true, characterData: true, subtree: true });
    return seen;
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(500);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(1200);
  expect((await shown.jsonValue()).filter((t) => t !== retail)).toEqual([]);
  await expect(counter).toHaveText(retail);
  expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).toHaveLength(1);
});
