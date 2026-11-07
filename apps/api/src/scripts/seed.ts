/**
 * Development seed: an admin, a demo user with $1,000, ~40 coin types (with
 * multiple physical units of the common ones) and three active packs whose
 * expected value sits near 90% inside an 85-95% band.
 *
 *   pnpm db:migrate && pnpm db:seed
 */
import { eq } from 'drizzle-orm';
import { createDb, schema } from '@rip/db';
import {
  activatePack,
  addToPool,
  checkEvBand,
  consoleAlerts,
  createPack,
  formatUsd,
  intakeItem,
  parseSeedKey,
  startDeposit,
  type Actor,
  type CoreContext,
} from '@rip/core';
import type { CoinAttributes } from '@rip/category-coins';
import { loadEnv } from '../env';
import { fakePayments } from '../providers';
import { buildRegistry } from '../registry';

type CoinType = {
  title: string;
  units: number;
  guide: number; // dollars, whole numbers only
  a: Omit<CoinAttributes, 'certNumber' | 'guideValueCents' | 'country' | 'designation'> & { designation?: string | null };
};

const SILVER_DOLLAR = 773_440;
const coin = (
  title: string,
  units: number,
  guide: number,
  grader: 'PCGS' | 'NGC',
  grade: string,
  year: number,
  mintMark: string | null,
  denomination: string,
  series: string,
  metal: CoinAttributes['metal'],
  micro: number,
  designation: string | null = null,
): CoinType => ({ title, units, guide, a: { grader, grade, year, mintMark, denomination, series, metal, metalContentMicroOzt: micro, designation } });

const STARTER: CoinType[] = [
  coin('2023 Lincoln Cent, PCGS MS66RD', 12, 15, 'PCGS', 'MS66', 2023, null, '1c', 'Lincoln Shield Cent', 'copper', 0, 'RD'),
  coin('2022-D Jefferson Nickel, NGC MS66', 12, 15, 'NGC', 'MS66', 2022, 'D', '5c', 'Jefferson Nickel', 'nickel', 0),
  coin('2021 Washington Quarter, PCGS MS67', 10, 16, 'PCGS', 'MS67', 2021, null, '25c', 'Washington Crossing the Delaware', 'clad', 0),
  coin('1964 Roosevelt Dime, PCGS MS65', 8, 18, 'PCGS', 'MS65', 1964, null, '10c', 'Roosevelt Dime', 'silver', 72_340),
  coin('1964-D Washington Quarter, PCGS MS64', 8, 22, 'PCGS', 'MS64', 1964, 'D', '25c', 'Washington Quarter', 'silver', 180_840),
  coin('1964 Kennedy Half Dollar, NGC MS64', 6, 28, 'NGC', 'MS64', 1964, null, '50c', 'Kennedy Half Dollar', 'silver', 361_690),
  coin('1909 VDB Lincoln Cent, PCGS MS63BN', 4, 32, 'PCGS', 'MS63', 1909, null, '1c', 'Lincoln Wheat Cent', 'copper', 0, 'BN'),
  coin('1938-D Buffalo Nickel, PCGS MS65', 4, 40, 'PCGS', 'MS65', 1938, 'D', '5c', 'Buffalo Nickel', 'nickel', 0),
  coin('1921 Morgan Dollar, NGC AU58', 3, 45, 'NGC', 'AU58', 1921, null, '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('2024 American Silver Eagle 1 oz, PCGS MS69', 3, 48, 'PCGS', 'MS69', 2024, null, '$1', 'American Silver Eagle', 'silver', 1_000_000),
  coin('1923 Peace Dollar, PCGS MS63', 2, 55, 'PCGS', 'MS63', 1923, null, '$1', 'Peace Dollar', 'silver', SILVER_DOLLAR),
  coin('1881-S Morgan Dollar, PCGS MS66', 1, 160, 'PCGS', 'MS66', 1881, 'S', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('2021-CC Morgan Dollar, PCGS MS70', 1, 180, 'PCGS', 'MS70', 2021, 'CC', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR, 'First Day of Issue'),
];

const CORE: CoinType[] = [
  coin('1890 Morgan Dollar, NGC AU55', 8, 45, 'NGC', 'AU55', 1890, null, '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('1964 Kennedy Half Dollar Proof, PCGS PR67', 8, 55, 'PCGS', 'PR67', 1964, null, '50c', 'Kennedy Half Dollar', 'silver', 361_690),
  coin('1945-D Mercury Dime, PCGS MS66FB', 8, 60, 'PCGS', 'MS66', 1945, 'D', '10c', 'Mercury Dime', 'silver', 72_340, 'FB'),
  coin('1926 Peace Dollar, PCGS MS64', 6, 70, 'PCGS', 'MS64', 1926, null, '$1', 'Peace Dollar', 'silver', SILVER_DOLLAR),
  coin('1986 American Silver Eagle 1 oz, PCGS MS69', 6, 75, 'PCGS', 'MS69', 1986, null, '$1', 'American Silver Eagle', 'silver', 1_000_000),
  coin('1885-O Morgan Dollar, PCGS MS64', 5, 85, 'PCGS', 'MS64', 1885, 'O', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('1878 7TF Morgan Dollar, NGC MS62', 5, 90, 'NGC', 'MS62', 1878, null, '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR, '7TF'),
  coin('1942 Walking Liberty Half Dollar, PCGS MS65', 4, 95, 'PCGS', 'MS65', 1942, null, '50c', 'Walking Liberty Half', 'silver', 361_690),
  coin('2023-S American Silver Eagle Proof, PCGS PR70DCAM', 3, 110, 'PCGS', 'PR70', 2023, 'S', '$1', 'American Silver Eagle', 'silver', 1_000_000, 'DCAM'),
  coin('1898-O Morgan Dollar, PCGS MS65', 2, 210, 'PCGS', 'MS65', 1898, 'O', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('2024 American Gold Eagle 1/10 oz, PCGS MS70', 1, 360, 'PCGS', 'MS70', 2024, null, '$5', 'American Gold Eagle', 'gold', 100_000),
  coin('2021 American Gold Eagle 1/4 oz Type 2, PCGS MS70', 1, 860, 'PCGS', 'MS70', 2021, null, '$10', 'American Gold Eagle', 'gold', 250_000, 'Type 2'),
];

const ELITE: CoinType[] = [
  coin('1879-S Morgan Dollar, PCGS MS65', 5, 260, 'PCGS', 'MS65', 1879, 'S', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('1883-CC Morgan Dollar, NGC MS64', 4, 420, 'NGC', 'MS64', 1883, 'CC', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('1881-CC Morgan Dollar, PCGS MS64', 3, 650, 'PCGS', 'MS64', 1881, 'CC', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('2024 American Gold Eagle 1/4 oz, PCGS MS69', 3, 800, 'PCGS', 'MS69', 2024, null, '$10', 'American Gold Eagle', 'gold', 250_000),
  coin('1911 Indian Head Half Eagle $5, PCGS AU58', 2, 820, 'PCGS', 'AU58', 1911, null, '$5', 'Indian Head Half Eagle', 'gold', 241_870),
  coin('1889-CC Morgan Dollar, PCGS VG8', 2, 950, 'PCGS', 'VG8', 1889, 'CC', '$1', 'Morgan Dollar', 'silver', SILVER_DOLLAR),
  coin('1916-D Mercury Dime, PCGS G4', 2, 1150, 'PCGS', 'G4', 1916, 'D', '10c', 'Mercury Dime', 'silver', 72_340),
  coin('2024 American Platinum Eagle 1 oz, PCGS MS69', 2, 1180, 'PCGS', 'MS69', 2024, null, '$100', 'American Platinum Eagle', 'platinum', 1_000_000),
  coin('1909-S VDB Lincoln Cent, PCGS VF30', 1, 1450, 'PCGS', 'VF30', 1909, 'S', '1c', 'Lincoln Wheat Cent', 'copper', 0, 'BN'),
  coin('1908 Indian Head Eagle $10, NGC MS61', 1, 1700, 'NGC', 'MS61', 1908, null, '$10', 'Indian Head Eagle', 'gold', 483_750),
  coin('2022 American Gold Eagle 1 oz, NGC MS70', 1, 3200, 'NGC', 'MS70', 2022, null, '$50', 'American Gold Eagle', 'gold', 1_000_000),
  coin('1904 Liberty Head Double Eagle $20, PCGS MS62', 1, 3250, 'PCGS', 'MS62', 1904, null, '$20', 'Liberty Head Double Eagle', 'gold', 967_500),
  coin('2023 American Gold Buffalo 1 oz, PCGS MS70', 1, 3350, 'PCGS', 'MS70', 2023, null, '$50', 'American Gold Buffalo', 'gold', 1_000_000),
  coin('1924 Saint-Gaudens Double Eagle $20, PCGS MS63', 1, 3400, 'PCGS', 'MS63', 1924, null, '$20', 'Saint-Gaudens Double Eagle', 'gold', 967_500),
  coin('1926 Saint-Gaudens Double Eagle $20, PCGS MS66', 1, 4800, 'PCGS', 'MS66', 1926, null, '$20', 'Saint-Gaudens Double Eagle', 'gold', 967_500),
];

const PACKS = [
  { slug: 'starter-silver', name: 'Starter Silver', tier: 'starter', price: 2_500n, coins: STARTER, description: 'Graded modern and classic US coins. A chance at a Morgan dollar.' },
  { slug: 'core-collector', name: 'Core Collector', tier: 'core', price: 10_000n, coins: CORE, description: 'Morgans, Peace dollars and proof silver, with fractional gold at the top.' },
  { slug: 'elite-gold', name: 'Elite Gold', tier: 'elite', price: 50_000n, coins: ELITE, description: 'Carson City silver and US gold, up to a Saint-Gaudens double eagle.' },
] as const;

let certSeq = 0;
function certFor(grader: 'PCGS' | 'NGC'): string {
  certSeq += 1;
  return grader === 'PCGS' ? `4${String(certSeq).padStart(7, '0')}` : `${5_000_000 + certSeq}-${String(certSeq % 1000).padStart(3, '0')}`;
}

/**
 * Pick integer weights w_i = round(1e6 * (minFmv / fmv_i)^alpha), with alpha
 * found by bisection so the pool's EV ratio lands at the target. Weights are
 * not money, so floating point is fine here; the EV check itself is exact.
 */
function solveWeights(fmvs: bigint[], price: bigint, targetBps: number): number[] {
  const min = Number(fmvs.reduce((m, v) => (v < m ? v : m)));
  const weightsFor = (alpha: number) => fmvs.map((v) => Math.max(1, Math.round(1e6 * (min / Number(v)) ** alpha)));
  const ratio = (w: number[]) => {
    const check = checkEvBand({ priceCents: price, targetEvBps: targetBps, evBandLowBps: 0, evBandHighBps: 1e9 }, w.map((weight, i) => ({ itemId: String(i), weight, fmvCents: fmvs[i]! })));
    return check.ratioBps ?? 0;
  };
  let lo = 0;
  let hi = 8;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (ratio(weightsFor(mid)) > targetBps) lo = mid;
    else hi = mid;
  }
  return weightsFor((lo + hi) / 2);
}

async function main() {
  const env = loadEnv();
  const { db, close } = createDb(env.DATABASE_URL);
  const ctx: CoreContext = {
    db,
    registry: buildRegistry(env),
    seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
    alerts: consoleAlerts,
    now: () => new Date(),
  };
  try {
    const [existing] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, 'starter-silver'));
    if (existing) {
      console.log('Already seeded (pack "starter-silver" exists). To start over: dropdb rip_dev && createdb rip_dev && pnpm db:migrate && pnpm db:seed');
      return;
    }

    const [admin] = await db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' }).returning();
    const actor: Actor = { type: 'admin', userId: admin!.id };

    for (const spec of PACKS) {
      const units: Array<{ id: string; fmv: bigint }> = [];
      for (const c of spec.coins) {
        for (let u = 0; u < c.units; u++) {
          const guideCents = BigInt(c.guide) * 100n;
          const { item, authenticated, reasons } = await intakeItem(ctx, actor, {
            categoryId: 'coins',
            title: c.title,
            attributes: { ...c.a, designation: c.a.designation ?? null, country: 'US', certNumber: certFor(c.a.grader as 'PCGS' | 'NGC'), guideValueCents: guideCents.toString() },
            costBasisCents: (guideCents * 85n) / 100n,
            storageLocation: `VAULT-A/${spec.tier.toUpperCase()}/${String(units.length + 1).padStart(3, '0')}`,
          });
          if (!authenticated) throw new Error(`seed item failed auth: ${c.title}: ${reasons.join('; ')}`);
          units.push({ id: item.id, fmv: item.fmvCents! });
        }
      }
      const weights = solveWeights(units.map((u) => u.fmv), spec.price, 9000);
      const pack = await createPack(ctx, actor, {
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        categoryId: 'coins',
        tier: spec.tier,
        priceCents: spec.price,
        targetEvBps: 9000,
        evBandLowBps: 8500,
        evBandHighBps: 9500,
      });
      const check = await addToPool(ctx, actor, pack.id, units.map((u, i) => ({ itemId: u.id, weight: weights[i]! })));
      await activatePack(ctx, actor, pack.id);
      console.log(`${spec.name.padEnd(15)} ${formatUsd(spec.price).padStart(8)}  ${String(units.length).padStart(3)} items  EV ${check.ok ? (check.ratioBps / 100).toFixed(2) : '?'}%`);
    }

    const [demo] = await db.insert(schema.users).values({ email: 'demo@rip.local', displayName: 'Demo' }).returning();
    await startDeposit(ctx, fakePayments, { userId: demo!.id, amountCents: 100_000n, idempotencyKey: 'seed-demo-deposit', geo: { ipRegion: 'US-NC', addressRegion: null } });
    console.log('Users: admin@rip.local (admin), demo@rip.local ($1,000.00). Sign in with POST /auth/email/start; dev responses include devCode.');
  } finally {
    await close();
  }
}

await main();
