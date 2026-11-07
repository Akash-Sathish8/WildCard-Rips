import { schema, type DbOrTx } from '@rip/db';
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
};

export const categoryFlag = (categoryId: string) => `category:${categoryId}`;

export interface FlagRow {
  flag: string;
  region: string;
  enabled: boolean;
}

/** Most specific row wins: subdivision, then country, then "*", then the code default. */
export function resolveFlag(rows: readonly FlagRow[], flag: string, region: string | null): boolean {
  const forFlag = rows.filter((r) => r.flag === flag);
  if (region) {
    const exact = forFlag.find((r) => r.region === region);
    if (exact) return exact.enabled;
    const country = forFlag.find((r) => r.region === countryOf(region));
    if (country) return country.enabled;
  }
  const global = forFlag.find((r) => r.region === '*');
  if (global) return global.enabled;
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

/** Region-level gate for a feature (and optionally a category). Throws a DomainError when blocked. */
export async function assertRegionAllows(
  ctx: CoreContext,
  geo: GeoContext,
  opts: { feature: string; categoryId?: string },
): Promise<void> {
  const regions = regionsToCheck(geo);
  const snap = await loadComplianceSnapshot(ctx.db);
  for (const region of regions) {
    if (isRegionListed(snap.blockedRegions, region)) {
      throw new DomainError('REGION_BLOCKED', 'This service is not available in your region', { region });
    }
    if (!resolveFlag(snap.flags, opts.feature, region)) {
      throw new DomainError('FEATURE_DISABLED', `${opts.feature} is not available in your region`, {
        region,
        feature: opts.feature,
      });
    }
    if (opts.categoryId) {
      const plugin = ctx.registry.get(opts.categoryId);
      if (isRegionListed(plugin.restrictedRegions ?? [], region) || !resolveFlag(snap.flags, categoryFlag(opts.categoryId), region)) {
        throw new DomainError('FEATURE_DISABLED', `${plugin.displayName} is not available in your region`, {
          region,
          categoryId: opts.categoryId,
        });
      }
    }
  }
}

/** Categories a user in `region` may see. */
export async function enabledCategoriesFor(ctx: CoreContext, region: string | null) {
  const snap = await loadComplianceSnapshot(ctx.db);
  const r = normalizeRegion(region);
  if (r && isRegionListed(snap.blockedRegions, r)) return [];
  return ctx.registry
    .list()
    .filter((p) => !r || (!isRegionListed(p.restrictedRegions ?? [], r) && resolveFlag(snap.flags, categoryFlag(p.id), r)));
}
