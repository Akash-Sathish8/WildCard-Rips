/**
 * Seed: an admin, a demo user with $1,000, and every installed category's catalog (with multiple
 * physical units of the common products) and packs, each with expected value near 90% inside an
 * 85-95% band. Catalogs come from apps/api/src/registry.ts (fragrances: docs/fragrance-catalog.json,
 * shared with the iOS mock; `mockWeight` there is for the mock only, weights here are solved per
 * physical unit). What we pay for a unit comes from docs/catalog-prices.csv (`cost_cents`, by
 * product key), which never reaches the app.
 *
 * Re-runnable: a pack whose slug already exists is skipped, so after adding a category (or a pack)
 * running it again stocks only what's new. The admin and demo accounts are created once.
 *
 *   pnpm db:seed    (migrates DATABASE_URL first)
 */
import { hash as hashPassword } from '@node-rs/argon2';
import { eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { openDatabase } from '../database';
import { consoleAlerts, nextStockSeq, parseSeedKey, recordStock, repriceAndRebalance, startDeposit, type Actor, type CoreContext } from '@rip/core';
import { loadEnv } from '../env';
import { TERMS_VERSION } from '../profile';
import { fakePayments } from '../providers';
import { buildRegistry, INSTALLED_CATEGORIES } from '../registry';
import { seedMayAssumeStock, stockCatalogPacks } from '../stock';

/**
 * The seeded demo account. In production this is App Review's login: set
 * REVIEW_ACCOUNT_EMAIL (the same one the API gives a fixed code to) and
 * REVIEW_ACCOUNT_PASSWORD before seeding. The defaults are for development only.
 */
const DEMO_EMAIL = (process.env.REVIEW_ACCOUNT_EMAIL || 'demo@rip.local').trim().toLowerCase();
const DEMO_PASSWORD = process.env.REVIEW_ACCOUNT_PASSWORD || 'wildcard-demo';
/**
 * SEED_DEMO=0 seeds the catalog and packs only (the production web launch). The demo account's
 * $1,000 goes through the fake payments provider: real-money databases must never get it, since
 * sell-backs of it would be withdrawable.
 * Staging never gets it either: its password is in this file (seed-staging.ts makes the accounts there).
 */
const SEED_DEMO = process.env.SEED_DEMO !== '0' && process.env.ENVIRONMENT !== 'staging';
if (SEED_DEMO && process.env.NODE_ENV === 'production' && (!process.env.REVIEW_ACCOUNT_EMAIL || !process.env.REVIEW_ACCOUNT_PASSWORD)) {
  throw new Error('Seeding production needs REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_PASSWORD (the demo account must not use the dev defaults), or SEED_DEMO=0');
}

async function main() {
  const env = loadEnv();
  const preview = process.env.JOKER_PREVIEW === '1';
  if (preview && (env.NODE_ENV === 'production' || env.PAYMENTS_PROVIDER !== 'fake' || env.PAYOUTS_PROVIDER !== 'fake' ||
    !/^postgres(?:ql)?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/rip_test_joker$/.test(env.DATABASE_URL))) {
    throw new Error('Joker preview requires local rip_test_joker and fake payments and payouts');
  }
  const { db, close } = await openDatabase(env);
  const ctx: CoreContext = {
    db,
    registry: buildRegistry(env),
    seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
    alerts: consoleAlerts,
    now: () => new Date(),
  };
  try {
    const [found] = await db.select().from(schema.users).where(eq(schema.users.email, 'admin@rip.local'));
    const admin = found ?? (await db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' }).returning())[0]!;
    const actor: Actor = { type: 'admin', userId: admin.id };

    // Photos: IMAGE_BASE_URL (e.g. https://img.ripwildcard.com/bottles); unset, the apps draw each item.
    const { created } = await stockCatalogPacks(ctx, actor, {
      joker: preview ? 'local-preview' : undefined,
      // Development and tests get the hidden categories too; production only by ops catalog:stock --category.
      categories: process.env.NODE_ENV === 'production' ? undefined : INSTALLED_CATEGORIES.filter((c) => c.catalog && ctx.registry.has(c.id)).map((c) => c.id),
      imageBaseUrl: process.env.IMAGE_BASE_URL,
      hidePlaceholderCredit: process.env.NODE_ENV === 'production',
      log: (line) => console.log(line),
    });
    if (created.length === 0) console.log('Every catalog pack is already seeded.');

    // No store check runs here: categories that only have what their stores have (soldOutLeaves) start as if one just had. Only where NODE_ENV says development or test.
    const strict = ctx.registry.list().filter((c) => c.soldOutLeaves).map((c) => c.id);
    if (seedMayAssumeStock(process.env.NODE_ENV) && strict.length) {
      const { items: i, productPrices: p } = schema;
      const now = ctx.now();
      const products = await db.selectDistinctOn([i.productKey], { productKey: i.productKey, retailCents: i.oracleFmvCents }).from(i).where(inArray(i.categoryId, strict)).orderBy(i.productKey);
      const rows = products.filter((x) => x.productKey && x.retailCents).map((x) => ({ productKey: x.productKey!, retailCents: x.retailCents!, source: 'seed', asOf: now, priceSource: 'seed', priceAsOf: now }));
      if (rows.length) await db.insert(p).values(rows).onConflictDoNothing();
      await recordStock(db, rows.map(({ productKey }) => ({ productKey, source: 'seed', inStock: true, readAt: now })), await nextStockSeq(db), now);
      await repriceAndRebalance(ctx, actor, { feed: null, onlyAutoPaused: true });
    } else if (strict.length) console.log(`Off sale until a store check (or seed with NODE_ENV=development): ${strict.join(', ')}.`);

    if (!SEED_DEMO) {
      console.log('Users: admin@rip.local (admin). No demo account.');
      return;
    }
    const [hasDemo] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, DEMO_EMAIL));
    if (hasDemo) {
      console.log(`Users: admin@rip.local (admin), ${DEMO_EMAIL} (already there).`);
      return;
    }
    const [demo] = await db
      .insert(schema.users)
      .values({ email: DEMO_EMAIL, displayName: 'Demo', passwordHash: await hashPassword(DEMO_PASSWORD), legalFirstName: 'Demo', legalLastName: 'User', claimedDateOfBirth: '1995-06-15', homeRegion: 'NC', termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION, onboardedAt: new Date() })
      .returning();
    await db.insert(schema.addresses).values({ userId: demo!.id, line1: '100 E Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' });
    await startDeposit(ctx, fakePayments, { userId: demo!.id, amountCents: 100_000n, idempotencyKey: 'seed-demo-deposit', geo: { ipRegion: 'US-NC', addressRegion: null }, payer: { email: DEMO_EMAIL, firstName: 'Demo', lastName: 'User', address: null, ip: '127.0.0.1' } });
    const shown = process.env.NODE_ENV === 'production' ? '(REVIEW_ACCOUNT_PASSWORD)' : DEMO_PASSWORD;
    console.log(`Users: admin@rip.local (admin), ${DEMO_EMAIL} / ${shown} ($1,000.00). Sign in with POST /auth/email/start; dev responses include devCode.`);
  } finally {
    await close();
  }
}

await main();
