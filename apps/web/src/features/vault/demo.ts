/**
 * Development only (inert in production builds): the web side of Demo.swift's DEMO_FREEZE_AT.
 * `?freeze=<seconds>` holds the vault opening at that moment, drawn exactly as it stands then,
 * so apps/web/parity can compare single frames with the iOS app. The clock behind time-driven
 * effects (noise, tremor, dust) starts from the same fixed date as Demo.frozenEpoch.
 */

/** Demo.frozenEpoch: 800,000,000 s after 2001-01-01 (Apple's reference date). */
export const FROZEN_EPOCH_REF_SECONDS = 800_000_000;
/** Apple's reference date (2001-01-01T00:00:00Z) in Unix seconds. */
export const APPLE_REF_UNIX = 978_307_200;

function read(): number | null {
  if (!import.meta.env.DEV) return null;
  const raw = new URLSearchParams(location.search).get('freeze');
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

/** Seconds into the vault opening to hold on; null = time runs. */
export const FREEZE_AT: number | null = read();

/** Frozen: the moment the opening started, as a Date (purchases and the sell timer count from it). */
export const frozenEpochDate = (): Date => new Date((APPLE_REF_UNIX + FROZEN_EPOCH_REF_SECONDS) * 1000);
