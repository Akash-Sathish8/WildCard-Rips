import { schema, type DbOrTx } from '@rip/db';
import { eq } from 'drizzle-orm';
import { DEMO_ACCOUNT_FLAG } from '../accounts/demo';
import type { CategoryPlugin } from '../categories/plugin';
import type { CoreContext } from '../context';
import { DomainError } from '../errors';

/**
 * Regions are ISO 3166-1 alpha-2 ("US", "CA") or ISO 3166-2 ("US-WA", "CA-QC").
 * A country-level rule applies to all of its subdivisions.
 */
export const REGION_RE = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;

export function normalizeRegion(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = code.trim().toUpperCase();
  return REGION_RE.test(c) ? c : null;
}

export function countryOf(region: string): string {
  return region.slice(0, 2);
}

/** True if `rule` (e.g. "US" or "US-WA") covers `region`. */
export function regionCovers(rule: string, region: string): boolean {
  return rule === region || (rule.length === 2 && countryOf(region) === rule);
}

export function isRegionListed(list: readonly string[], region: string): boolean {
  return list.some((rule) => regionCovers(rule, region));
}

/** Product features that can be switched per jurisdiction without a deploy. */
export const FEATURE_DEFAULTS: Record<string, boolean> = {
  packs: true,
  buyback: true,
  shipping: true,
  withdrawals: true,
  deposits: true,
  battles: false,
  /** The Vault tab (every category in one place, filtered For Him / For Her). */
  vault: true,
};

/** Features the apps ask about for the viewer (GET /packs -> features). */
export const VIEWER_FEATURES = ['vault'] as const;
export type ViewerFeature = (typeof VIEWER_FEATURES)[number];

export const categoryFlag = (categoryId: string) => `category:${categoryId}`;

export interface FlagRow {
  flag: string;
  region: string;
  enabled: boolean;
}

/**
 * Most specific row wins: subdivision, then country, then "*", then the code default
 * (`fallback` when given, else FEATURE_DEFAULTS; categories default on, unknown flags off).
 */
export function resolveFlag(rows: readonly FlagRow[], flag: string, region: string | null, fallback?: boolean): boolean {
  const forFlag = rows.filter((r) => r.flag === flag);
  if (region) {
    const exact = forFlag.find((r) => r.region === region);
    if (exact) return exact.enabled;
    const country = forFlag.find((r) => r.region === countryOf(region));
    if (country) return country.enabled;
  }
  const global = forFlag.find((r) => r.region === '*');
  if (global) return global.enabled;
  if (fallback !== undefined) return fallback;
  if (flag in FEATURE_DEFAULTS) return FEATURE_DEFAULTS[flag]!;
  return flag.startsWith('category:'); // categories default on; unknown flags default off
}

export interface ComplianceSnapshot {
  blockedRegions: string[];
  flags: FlagRow[];
}

export async function loadComplianceSnapshot(db: DbOrTx): Promise<ComplianceSnapshot> {
  const [blocked, flags] = await Promise.all([
    db.select({ code: schema.blockedRegions.code }).from(schema.blockedRegions),
    db.select({ flag: schema.featureFlags.flag, region: schema.featureFlags.region, enabled: schema.featureFlags.enabled }).from(schema.featureFlags),
  ]);
  return { blockedRegions: blocked.map((b) => b.code), flags };
}

/**
 * Who is asking, for flags that can be switched on per person: admins see every category, and
 * a `feature_flag_users` row turns one flag on (or off) for one user, whatever the region rows say.
 * Region blocks and a category's restrictedRegions still win.
 */
export interface ViewerFlags {
  admin: boolean;
  /** flag -> enabled, from feature_flag_users. */
  overrides: ReadonlyMap<string, boolean>;
}

export const NO_VIEWER: ViewerFlags = { admin: false, overrides: new Map() };

export async function loadViewerFlags(db: DbOrTx, userId: string | null | undefined): Promise<ViewerFlags> {
  if (!userId) return NO_VIEWER;
  const [[user], rows] = await Promise.all([
    db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, userId)),
    db
      .select({ flag: schema.featureFlagUsers.flag, enabled: schema.featureFlagUsers.enabled })
      .from(schema.featureFlagUsers)
      .where(eq(schema.featureFlagUsers.userId, userId)),
  ]);
  return { admin: user?.role === 'admin', overrides: new Map(rows.map((r) => [r.flag, r.enabled])) };
}

/**
 * Whether this viewer sees the same catalog (GET /packs, /packs/:id, /categories) as a signed-out
 * visitor from the same place. A catalog differs by viewer only through ViewerFlags: an admin sees
 * every flag on, and a feature_flag_users row (a demo account, a tester) changes what they see.
 * The web app then asks for the catalog without its cookie, and the edge answers from its cache
 * instead of the API (2026-12-15: every signed-in shelf view reached the one API container).
 * Their own fairness state still comes from GET /me.
 */
export function catalogSharedFor(viewer: ViewerFlags): boolean {
  return !viewer.admin && viewer.overrides.size === 0;
}

/**
 * Whether `plugin` is on for this viewer in `region` (null = unknown region: only the "*" rows
 * and the default apply). Restricted regions always win.
 */
export function categoryEnabled(
  plugin: Pick<CategoryPlugin, 'id' | 'restrictedRegions'>,
  flags: readonly FlagRow[],
  region: string | null,
  viewer: ViewerFlags = NO_VIEWER,
): boolean {
  if (region && isRegionListed(plugin.restrictedRegions ?? [], region)) return false;
  // A demo account (play money) sees every category, hidden ones included.
  if (viewer.overrides.get(DEMO_ACCOUNT_FLAG) === true) return true;
  return featureEnabled(categoryFlag(plugin.id), flags, region, viewer, true);
}

/**
 * Whether `flag` is on for this viewer in `region`: their own row, then admin (every flag on),
 * then the region rows, then `fallback` (else FEATURE_DEFAULTS).
 */
export function featureEnabled(flag: string, flags: readonly FlagRow[], region: string | null, viewer: ViewerFlags = NO_VIEWER, fallback?: boolean): boolean {
  const own = viewer.overrides.get(flag);
  if (own !== undefined) return own;
  if (viewer.admin) return true;
  return resolveFlag(flags, flag, region, fallback);
}

/** The app-facing features (VIEWER_FEATURES) for this viewer and region. */
export async function viewerFeatures(ctx: CoreContext, region: string | null, userId?: string | null): Promise<Record<ViewerFeature, boolean>> {
  const [snap, viewer] = await Promise.all([loadComplianceSnapshot(ctx.db), loadViewerFlags(ctx.db, userId)]);
  const r = normalizeRegion(region);
  return Object.fromEntries(VIEWER_FEATURES.map((f) => [f, featureEnabled(f, snap.flags, r, viewer)])) as Record<ViewerFeature, boolean>;
}

/** Where the request is coming from. Both must pass when present. */
export interface GeoContext {
  /** From IP geolocation. Required for any purchase. */
  ipRegion: string | null;
  /** From the user's verified address, once they have one. */
  addressRegion: string | null;
}

function regionsToCheck(geo: GeoContext): string[] {
  const ip = normalizeRegion(geo.ipRegion);
  if (!ip) throw new DomainError('REGION_UNKNOWN', 'We could not determine your location');
  const addr = normalizeRegion(geo.addressRegion);
  return addr && addr !== ip ? [ip, addr] : [ip];
}

/** What a player is told when a feature is switched off where they are. */
export function regionOffMessage(region: string): string {
  return countryOf(region) === 'US' ? 'Not available in your state yet.' : 'Wildcard is only available in the US.';
}

/** Region-level gate for a feature (and optionally a category). Throws a DomainError when blocked. */
export async function assertRegionAllows(
  ctx: CoreContext,
  geo: GeoContext,
  opts: { feature: string; categoryId?: string; userId?: string | null },
): Promise<void> {
  const regions = regionsToCheck(geo);
  const [snap, viewer] = await Promise.all([
    loadComplianceSnapshot(ctx.db),
    opts.categoryId ? loadViewerFlags(ctx.db, opts.userId) : Promise.resolve(NO_VIEWER),
  ]);
  for (const region of regions) {
    if (isRegionListed(snap.blockedRegions, region)) {
      throw new DomainError('REGION_BLOCKED', 'This service is not available in your region', { region });
    }
    if (!resolveFlag(snap.flags, opts.feature, region)) {
      // Shown to the player as is (the pay sheet, the rip button): say where, not the flag's name.
      throw new DomainError('FEATURE_DISABLED', regionOffMessage(region), {
        region,
        feature: opts.feature,
      });
    }
    if (opts.categoryId) {
      const plugin = ctx.registry.get(opts.categoryId);
      if (!categoryEnabled(plugin, snap.flags, region, viewer)) {
        throw new DomainError('FEATURE_DISABLED', `${plugin.displayName} is not available in your region`, {
          region,
          categoryId: opts.categoryId,
        });
      }
    }
  }
}

/** Categories a user in `region` may see (`userId` adds their admin role and per-user flags). */
export async function enabledCategoriesFor(ctx: CoreContext, region: string | null, userId?: string | null) {
  const [snap, viewer] = await Promise.all([loadComplianceSnapshot(ctx.db), loadViewerFlags(ctx.db, userId)]);
  const r = normalizeRegion(region);
  if (r && isRegionListed(snap.blockedRegions, r)) return [];
  return ctx.registry.list().filter((p) => categoryEnabled(p, snap.flags, r, viewer));
}
