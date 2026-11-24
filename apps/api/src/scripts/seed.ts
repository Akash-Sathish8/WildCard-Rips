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
 *   pnpm db:migrate && pnpm db:seed
 */
import { readFileSync } from 'node:fs';
import { hash as hashPassword } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import { openLocal, schema } from '@rip/db';
import {
  activatePack,
  addToPool,
  consoleAlerts,
  createPack,
  formatUsd,
  intakeItem,
  parseSeedKey,
  solveVolatility,
  solveWeights,
  startDeposit,
  type Actor,
  type CoreContext,
} from '@rip/core';
import { loadCatalogs } from '../catalog';
import { loadEnv } from '../env';
import { TERMS_VERSION } from '../profile';
import { fakePayments } from '../providers';
import { buildRegistry } from '../registry';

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
 */
const SEED_DEMO = process.env.SEED_DEMO !== '0';
if (SEED_DEMO && process.env.NODE_ENV === 'production' && (!process.env.REVIEW_ACCOUNT_EMAIL || !process.env.REVIEW_ACCOUNT_PASSWORD)) {
  throw new Error('Seeding production needs REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_PASSWORD (the demo account must not use the dev defaults), or SEED_DEMO=0');
}

const COSTS = loadCosts(readFileSync(new URL('../../../../docs/catalog-prices.csv', import.meta.url), 'utf8'));

/**
 * Product photos by product key (docs/bottle-images.json, built by tools/images/manifest.py), served from
 * IMAGE_BASE_URL (e.g. https://img.ripwildcard.com/bottles). Unset: no photos, and the apps draw
 * each bottle. 'dev/' entries are unlicensed placeholders: production serves them too (Akash,
 * 2026-11-20) but without their "not licensed" credit, which only local development shows.
 */
const PHOTOS = loadPhotos(process.env.IMAGE_BASE_URL);

function loadPhotos(base: string | undefined): Map<string, { url: string; credit: string | null }> {
  const photos = new Map<string, { url: string; credit: string | null }>();
  if (!base) return photos;
  const root = base.replace(/\/+$/, '');
  const manifest = JSON.parse(readFileSync(new URL('../../../../docs/bottle-images.json', import.meta.url), 'utf8')) as {
    images: Record<string, { path: string; credit: string }>;
  };
  const hidePlaceholderCredit = process.env.NODE_ENV === 'production';
  for (const [key, img] of Object.entries(manifest.images)) {
    const placeholder = img.path.startsWith('dev/');
    photos.set(key, { url: `${root}/${img.path}`, credit: placeholder && hidePlaceholderCredit ? null : img.credit });
  }
  return photos;
}

/** key -> what we pay for one bottle, from docs/catalog-prices.csv. Server-side only. */
function loadCosts(csv: string): Map<string, bigint> {
  const [header, ...lines] = csv.split(/\r?\n/).filter((l) => l.trim() !== '');
  const cols = header!.split(',');
  const keyAt = cols.indexOf('key');
  const costAt = cols.indexOf('cost_cents');
  const costs = new Map<string, bigint>();
  for (const line of lines) {
    const cells = csvCells(line);
    const cost = cells[costAt]?.trim();
    if (cells[keyAt] && cost && /^\d+$/.test(cost)) costs.set(cells[keyAt]!, BigInt(cost));
  }
  return costs;
}

/** One CSV line into cells (quoted cells may hold commas and "" for a quote). */
function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { cells.push(cell); cell = ''; }
    else cell += ch;
  }
  cells.push(cell);
  return cells;
}

async function main() {
  const env = loadEnv();
  const { db, close } = openLocal({ file: env.DB_FILE, persist: true });
  const ctx: CoreContext = {
    db,
    registry: buildRegistry(env),
    seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
    alerts: consoleAlerts,
    now: () => new Date(),
  };
  try {
    const catalogs = await loadCatalogs(ctx.registry);
    const existing = new Set((await db.select({ slug: schema.packs.slug }).from(schema.packs)).map((p) => p.slug));
    const [found] = await db.select().from(schema.users).where(eq(schema.users.email, 'admin@rip.local'));
    const admin = found ?? (await db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' }).returning())[0]!;
    const actor: Actor = { type: 'admin', userId: admin.id };

    let created = 0;
    for (const catalog of catalogs) {
      for (const spec of catalog.packs) {
        if (existing.has(spec.slug)) continue;
        const pool = catalog.pools[spec.pool]!;
        const units: Array<{ id: string; fmv: bigint }> = [];
        for (const c of pool) {
          for (let u = 0; u < c.units; u++) {
            const { item, authenticated, reasons } = await intakeItem(ctx, actor, {
              categoryId: catalog.categoryId,
              title: c.title,
              attributes: c.unitAttributes(u),
              costBasisCents: COSTS.get(c.key) ?? c.costCents ?? (c.valueCents * 85n) / 100n,
              photos: PHOTOS.has(c.key) ? [PHOTOS.get(c.key)!.url] : [],
              photoCredit: PHOTOS.get(c.key)?.credit ?? null,
              productKey: c.key,
              storageLocation: `VAULT-A/${spec.slug.toUpperCase()}/${String(units.length + 1).padStart(3, '0')}`,
            });
            if (!authenticated) throw new Error(`seed item failed auth: ${c.title}: ${reasons.join('; ')}`);
            units.push({ id: item.id, fmv: item.fmvCents! });
          }
        }
        const band = { priceCents: spec.priceCents, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
        const values = units.map((u) => u.fmv);
        const solved = solveWeights(values, band);
        if (!solved.ok) throw new Error(`pack ${spec.slug}: its pool can't reach 90% EV (${solved.reason})`);
        const weights = solved.weights;
        // Steady and Wild odds; a level that can't reach its target is left unsolved (not offered).
        const steady = solveVolatility(values, band, 'steady');
        const wild = solveVolatility(values, band, 'wild');
        const pack = await createPack(ctx, actor, {
          slug: spec.slug,
          name: spec.name,
          description: spec.description,
          categoryId: catalog.categoryId,
          tier: spec.tier,
          shelf: spec.shelf,
          priceCents: spec.priceCents,
          targetEvBps: 9000,
          evBandLowBps: 8500,
          evBandHighBps: 9500,
        });
        const check = await addToPool(
          ctx,
          actor,
          pack.id,
          units.map((u, i) => ({ itemId: u.id, weight: weights[i]!, weightSteady: steady.ok ? steady.weights[i]! : null, weightWild: wild.ok ? wild.weights[i]! : null })),
        );
        await activatePack(ctx, actor, pack.id);
        created += 1;
        console.log(`${catalog.categoryId.padEnd(12)} ${spec.name.padEnd(15)} ${formatUsd(spec.priceCents).padStart(8)}  ${String(units.length).padStart(3)} items  EV ${check.ok ? (check.ratioBps / 100).toFixed(2) : '?'}%`);
      }
    }
    if (created === 0) console.log('Every catalog pack is already seeded. To start over: dropdb rip_dev && createdb rip_dev && pnpm db:migrate && pnpm db:seed');

    if (!SEED_DEMO) {
      console.log('Users: admin@rip.local (admin). No demo account (SEED_DEMO=0).');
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
