/**
 * The UI tour: every screen, sheet and state, with a screenshot and the checks in ./audit.ts.
 * Run through playwright.tour.config.ts (every width, Chromium and WebKit).
 *
 * Findings fail the test unless TOUR_STRICT=0. Known, accepted findings are listed in ALLOWED
 * with the reason. Every run writes test-results/tour/<project>/<state>.png and
 * test-results/tour/<project>/<state>.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn, sql, type TestUser } from '../support/backend';
import { axeAudit, layoutAudit, type Finding } from './audit';

const outRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../test-results/tour');
const strict = process.env.TOUR_STRICT !== '0';

/** Findings we accept, by check and a substring of the detail, with the reason. */
const ALLOWED: { check: string; match: string; why: string }[] = [
  // Ellipsis on purpose: long names in fixed rows (shelf captions, pool rows) end with "…".
  { check: 'truncated', match: '', why: 'reported for review in the screenshots, not a failure' },
  // Signed out, the app asks /me who is signed in; the 401 is the answer, and browsers log it.
  { check: 'console', match: '401 (Unauthorized)', why: 'the signed-out session probe' },
  // Page dots are one control, as UIPageControl: each dot is 44pt tall and as wide as the dot.
  { check: 'target', match: 'button.hiw-dot', why: 'page dots, a single control' },
];

interface Ctx {
  page: Page;
  context: BrowserContext;
}

interface State {
  name: string;
  /** Set up data and navigate; resolves once the screen is ready to look at. */
  open: (c: Ctx) => Promise<void>;
  /** Skip axe (e.g. the vault's canvas stage while it animates). */
  noAxe?: boolean;
}

/** A signed-in player with money and a few bottles. */
async function player(c: Ctx, opts: { dollars?: number; pulls?: number; tag?: string } = {}): Promise<TestUser> {
  const user = createUser({ tag: opts.tag ?? 'tour' });
  if (opts.dollars !== 0) await deposit(user, opts.dollars ?? 2_000);
  for (let i = 0; i < (opts.pulls ?? 0); i++) await ripPack(user, i === 0 ? 'niche-reserve' : i % 2 ? 'her-designer-edit' : 'designer-edit');
  await signIn(c.context, user);
  return user;
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => {});
  // Let entrances and sheet springs finish.
  await page.waitForTimeout(900);
}

async function go(c: Ctx, path: string, ready?: (p: Page) => Promise<unknown>): Promise<void> {
  await c.page.goto(path);
  if (ready) await ready(c.page);
  await settle(c.page);
}

const heading = (name: string | RegExp) => (p: Page) => expect(p.getByRole('heading', { name }).first()).toBeVisible();
const dialog = (name: string | RegExp) => (p: Page) => expect(p.getByRole('dialog', { name }).first()).toBeVisible();

/** Open a pack, rip it, skip the vault, and wait for the decision panel. */
async function ripToDecision(c: Ctx, slug: string): Promise<void> {
  await player(c, { dollars: 2_000 });
  await go(c, `/packs/${slug}`, (p) => expect(p.getByRole('button', { name: /^Rip pack/i }).first()).toBeVisible());
  await c.page.getByRole('button', { name: /^Rip pack/i }).first().click();
  const stage = c.page.getByRole('dialog', { name: /^Opening / });
  const vault = stage.getByRole('img', { name: /^Vault open\./ });
  await expect(vault).toBeVisible({ timeout: 60_000 });
  const box = (await vault.boundingBox())!;
  if (test.info().project.use.hasTouch) await vault.tap({ position: { x: box.width / 2, y: box.height * 0.2 } });
  else await c.page.keyboard.press('Space');
  await expect(stage.getByText('Retail value')).toBeVisible({ timeout: 30_000 });
  await c.page.waitForTimeout(2_500);
}

/** Signed out on a page, then Sign in: the account gate's sheet. */
async function openGate(c: Ctx, path: string, ready: (p: Page) => Promise<unknown>): Promise<void> {
  await go(c, path, heading('Packs'));
  await c.page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await ready(c.page);
  await settle(c.page);
}

const STATES: State[] = [
  // Signed out: the app to browse, and the account gate's sheet
  { name: 'packs-signed-out', open: (c) => go(c, '/packs', heading('Packs')) },
  { name: 'pack-signed-out', open: (c) => go(c, '/packs/designer-edit', (p) => expect(p.getByRole('button', { name: 'Rip pack' })).toBeVisible()) },
  { name: 'collection-signed-out', open: (c) => go(c, '/collection', (p) => expect(p.getByText('Sign in to see your collection.')).toBeVisible()) },
  { name: 'profile-signed-out', open: (c) => go(c, '/profile', (p) => expect(p.getByText('Sign in to see your account.')).toBeVisible()) },
  {
    name: 'signin',
    open: async (c) => {
      await go(c, '/packs/designer-edit', (p) => expect(p.getByRole('button', { name: 'Rip pack' })).toBeVisible());
      await c.page.getByRole('button', { name: 'Rip pack' }).click();
      await dialog('Sign in')(c.page);
      await settle(c.page);
    },
  },
  { name: 'signin-email', open: (c) => openGate(c, '/packs?step=email', (p) => expect(p.getByRole('textbox', { name: 'Email' })).toBeVisible()) },
  {
    name: 'signin-forgot',
    open: async (c) => {
      await openGate(c, '/packs?step=email', (p) => expect(p.getByRole('textbox', { name: 'Email' })).toBeVisible());
      await c.page.getByRole('button', { name: 'Forgot password?' }).click();
      await settle(c.page);
    },
  },
  {
    name: 'signin-invite-only',
    open: async (c) => {
      await openGate(c, '/packs?step=email', (p) => expect(p.getByRole('textbox', { name: 'Email' })).toBeVisible());
      await c.page.getByRole('textbox', { name: 'Email' }).fill(`tour-new-${Date.now()}-a-rather-long-address@example-university.edu`);
      await c.page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
      await c.page.getByRole('button', { name: 'Continue', exact: true }).click();
      await settle(c.page);
    },
  },

  // The state + 18+ step (in the sheet, at Rip)
  {
    name: 'onboarding-eligibility',
    open: async (c) => {
      await signIn(c.context, createUser({ tag: 'tour-ob', onboarded: false }));
      await go(c, '/packs/designer-edit', (p) => expect(p.getByRole('button', { name: /Rip pack|and rip$/i })).toBeVisible());
      await c.page.getByRole('button', { name: /Rip pack|and rip$/i }).click();
      await heading(/before you/i)(c.page);
      await settle(c.page);
    },
  },
  {
    name: 'terms-update',
    open: async (c) => {
      const u = createUser({ tag: 'tour-terms' });
      sql(`update users set terms_version = '2026-01-01' where id = '${u.id}'`);
      await signIn(c.context, u);
      await go(c, '/', heading(/updated our terms/i));
    },
  },
  ...[0, 1, 2, 3, 4].map((n) => ({
    name: `how-it-works-${n}`,
    open: async (c: Ctx) => {
      await player(c, { dollars: 0 });
      await go(c, `/profile?sheet=how-it-works&page=${n}`, dialog(/how it works/i));
    },
  })),

  // Packs
  { name: 'packs', open: async (c) => { await player(c); await go(c, '/packs', heading('Packs')); } },
  { name: 'packs-her', open: async (c) => { await player(c); await go(c, '/packs?shelf=fragrances:her', heading('Packs')); } },
  { name: 'packs-broke', open: async (c) => { await player(c, { dollars: 0 }); await go(c, '/packs', heading('Packs')); } },
  ...['minis', 'daily-wear', 'designer-edit', 'niche-reserve', 'her-minis', 'her-daily-wear', 'her-designer-edit', 'her-niche-reserve'].map((slug) => ({
    name: `pack-${slug}`,
    open: async (c: Ctx) => {
      await player(c);
      await go(c, `/packs/${slug}`, (p) => expect(p.getByRole('button', { name: /^Rip pack/i }).first()).toBeVisible());
    },
  })),
  { name: 'pack-wild', open: async (c) => { await player(c); await go(c, '/packs/designer-edit?volatility=wild', (p) => expect(p.getByRole('button', { name: /^Rip pack/i }).first()).toBeVisible()); } },
  { name: 'pack-broke', open: async (c) => { await player(c, { dollars: 0 }); await go(c, '/packs/daily-wear', (p) => expect(p.getByRole('button', { name: /add funds and rip/i }).first()).toBeVisible()); } },
  { name: 'pack-odds', open: async (c) => { await player(c); await go(c, '/packs/niche-reserve?sheet=odds', dialog(/volatility/i)); } },
  { name: 'pack-fairness', open: async (c) => { await player(c); await go(c, '/packs/niche-reserve?sheet=fairness', dialog(/provabl|fair/i)); } },
  { name: 'pack-pay', open: async (c) => { await player(c, { dollars: 0 }); await go(c, '/packs/daily-wear?sheet=pay', dialog(/./)); } },
  // For Her: the vanity look on the pack page and every sheet it opens.
  { name: 'pack-her-broke', open: async (c) => { await player(c, { dollars: 0 }); await go(c, '/packs/her-daily-wear', (p) => expect(p.getByRole('button', { name: /add funds and rip/i }).first()).toBeVisible()); } },
  { name: 'pack-her-odds', open: async (c) => { await player(c); await go(c, '/packs/her-niche-reserve?sheet=odds', dialog(/volatility/i)); } },
  { name: 'pack-her-fairness', open: async (c) => { await player(c); await go(c, '/packs/her-niche-reserve?sheet=fairness', dialog(/provabl|fair/i)); } },
  { name: 'pack-her-pay', open: async (c) => { await player(c, { dollars: 0 }); await go(c, '/packs/her-daily-wear?sheet=pay', dialog(/./)); } },

  // Rip
  { name: 'rip-decision', noAxe: true, open: (c) => ripToDecision(c, 'niche-reserve') },
  {
    name: 'rip-kept',
    noAxe: true,
    open: async (c) => {
      await ripToDecision(c, 'designer-edit');
      await c.page.getByRole('dialog', { name: /^Opening / }).getByRole('button', { name: /^Keep/ }).click();
      await settle(c.page);
    },
  },
  {
    name: 'rip-sold',
    noAxe: true,
    open: async (c) => {
      await ripToDecision(c, 'daily-wear');
      await c.page.getByRole('dialog', { name: /^Opening / }).getByRole('button', { name: /^Sell back/i }).click();
      await settle(c.page);
    },
  },

  // For Her's rip, on the dev preview's stand-in server (nothing bought): the vanity's stage
  // light at the reveal and once the panel is up (the vault frozen at that moment).
  ...(
    [
      ['common', 'her-minis', 7.6],
      ['epic', 'her-niche-reserve', 8.9],
    ] as const
  ).flatMap(([tier, pack, reveal]) =>
    [
      { name: `rip-her-${tier}-reveal`, freeze: reveal, ready: (p: Page) => expect(p.getByRole('dialog', { name: /^Opening / })).toBeVisible({ timeout: 30_000 }) },
      { name: `rip-her-${tier}`, freeze: 12, ready: (p: Page) => expect(p.getByText('Retail value')).toBeVisible({ timeout: 30_000 }) },
    ].map(({ name, freeze, ready }) => ({
      name,
      noAxe: true,
      open: async (c: Ctx) => {
        await player(c, { dollars: 0 });
        await go(c, `/src/features/rip/preview/index.html?pack=${pack}&rarity=${tier}&freeze=${freeze}`, ready);
        await c.page.waitForTimeout(3_000);
      },
    })),
  ),

  // Collection
  { name: 'collection-empty', open: async (c) => { await player(c); await go(c, '/collection', heading('Collection')); } },
  { name: 'collection', open: async (c) => { await player(c, { pulls: 5 }); await go(c, '/collection', heading('Collection')); } },
  { name: 'collection-many', open: async (c) => { await player(c, { dollars: 2_500, pulls: 9 }); await go(c, '/collection', heading('Collection')); } },
  { name: 'collection-item', open: async (c) => { await player(c, { pulls: 2 }); await go(c, '/collection?sheet=item', dialog(/./)); } },
  { name: 'collection-ship', open: async (c) => { await player(c, { pulls: 2 }); await go(c, '/collection?sheet=ship', dialog(/./)); } },
  { name: 'collection-collector', open: async (c) => { await player(c, { pulls: 1 }); await go(c, '/collection?sheet=collector', dialog(/collector/i)); } },

  // Wallet
  { name: 'wallet', open: async (c) => { await player(c, { pulls: 2 }); await go(c, '/wallet', heading('Wallet')); } },
  { name: 'wallet-empty', open: async (c) => { await player(c, { dollars: 0 }); await go(c, '/wallet', heading('Wallet')); } },
  { name: 'wallet-deposit', open: async (c) => { await player(c); await go(c, '/wallet?sheet=deposit', dialog(/add funds/i)); } },

  // Profile
  { name: 'profile', open: async (c) => { await player(c); await go(c, '/profile', heading('Profile')); } },
  { name: 'profile-fairness', open: async (c) => { await player(c, { pulls: 3 }); await go(c, '/profile/fairness', heading(/provable odds/i)); } },
  { name: 'profile-proof', open: async (c) => { await player(c, { pulls: 2 }); await go(c, '/profile/fairness?sheet=proof', dialog(/./)); } },
  { name: 'profile-shipments', open: async (c) => { await player(c); await go(c, '/profile/shipments', heading(/shipments/i)); } },
  { name: 'profile-address', open: async (c) => { await player(c); await go(c, '/profile/address', heading(/address/i)); } },
  { name: 'profile-username', open: async (c) => { await player(c); await go(c, '/profile/username', heading(/username/i)); } },
  {
    name: 'profile-delete',
    open: async (c) => {
      await player(c);
      await go(c, '/profile', heading('Profile'));
      await c.page.getByRole('button', { name: 'Delete account' }).first().click();
      await settle(c.page);
    },
  },
];

for (const state of STATES) {
  test(state.name, async ({ page, context }, info) => {
    const touch = !!info.project.use.hasTouch;
    const findings: Finding[] = [];
    page.on('console', (m) => {
      // Linux WebKit (CI) logs the viewport meta's interactive-widget, which it doesn't know, as an error.
      if (m.type() === 'error' && !m.text().startsWith('Viewport argument key')) findings.push({ check: 'console', detail: m.text().slice(0, 200) });
    });
    page.on('pageerror', (e) => findings.push({ check: 'pageerror', detail: e.message.slice(0, 200) }));
    page.on('response', (r) => {
      if (r.status() >= 500) findings.push({ check: 'http', detail: `${r.status()} ${r.url()}` });
    });

    await state.open({ page, context });

    const dir = resolve(outRoot, info.project.name);
    mkdirSync(dir, { recursive: true });
    // What the screen shows first, then its end (the audit scrolls the page and any sheet down).
    await page.screenshot({ path: resolve(dir, `${state.name}.png`) });
    findings.push(...(await layoutAudit(page, touch)));
    await page.screenshot({ path: resolve(dir, `${state.name}~end.png`) });
    // Back to the top for axe: content scrolled under a bar's soft edge isn't what contrast is about.
    await page.evaluate(() => {
      for (const el of [document.scrollingElement, ...document.querySelectorAll('.sheet, .sheet-body, [data-scroll]')]) if (el) el.scrollTop = 0;
    });
    if (!state.noAxe) findings.push(...(await axeAudit(page)));

    writeFileSync(resolve(dir, `${state.name}.json`), JSON.stringify(findings, null, 2));
    const failing = findings.filter((f) => !ALLOWED.some((a) => a.check === f.check && f.detail.includes(a.match)));
    if (strict) expect(failing, `${state.name} @ ${info.project.name}`).toEqual([]);
  });
}

