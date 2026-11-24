/**
 * Watches Wildcard's USDC account on Solana and credits deposits.
 *
 * Every transaction that touches the account is read once it's finalized, oldest first, and
 * recorded in chain_transfers BEFORE anything is credited. Crediting goes through the same
 * creditDepositPayment as card processors (exact amount, claimed once, idempotent ledger key), with
 * the transaction signature as the payment id, so re-reading a transaction can never pay twice.
 * The cursor (the last signature fully handled) only moves after a transaction is done.
 *
 * A transfer is credited automatically only when it is unambiguous: the exact amount of exactly one
 * open USDC deposit made in the 72 hours before it, from a sender we don't ignore. Everything else
 * is recorded as `unmatched` and emailed to ops, who credit it by hand (`ops usdc:credit`) or send it
 * back from Altitude.
 */
import type { FastifyBaseLogger } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { expireUsdcDeposits, microToCents, microToUsdcString, usdcDepositsMatching, type CoreContext, type PaymentsProvider } from '@rip/core';
import { creditDepositPayment } from './deposit-credit';
import { parseTransfer, type ParsedTransfer, type Watched } from './usdc-chain';
import type { SolanaRpc } from './solana-rpc';
import type { UsdcConfig } from './usdc';

/** How long one pass may hold the account before another process may take over. */
const LEASE_MS = 120_000;
/** Alert when no pass has succeeded for this long. */
const STALL_ALERT_MS = 5 * 60_000;
/** Most signatures one page of getSignaturesForAddress returns. */
const PAGE = 1000;

export interface PassReport {
  skipped?: 'lease held elsewhere' | 'already running';
  read: number;
  credited: number;
  unmatched: number;
  ignored: number;
  outgoing: number;
  expired: number;
}

export interface WatcherStatus {
  enabled: true;
  account: string;
  ok: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
  lagSeconds: number | null;
}

export interface UsdcWatcher {
  /** One pass now (or join the one running). */
  pass(): Promise<PassReport>;
  /** Ask for a pass soon (a player tapped "I've sent it"). */
  kick(): void;
  /** Keep passing: every `busyMs` while USDC deposits are open, `idleMs` otherwise. */
  start(opts?: { busyMs?: number; idleMs?: number }): void;
  stop(): void;
  status(): Promise<WatcherStatus>;
  /** Compare the chain with what we recorded and credited (daily, and `ops usdc:reconcile`). */
  reconcile(): Promise<ReconcileReport>;
}

export interface ReconcileReport {
  ok: boolean;
  onChainMicro: string;
  recordedMicro: string;
  creditedCents: string;
  matchedCents: string;
  otherAccounts: Array<{ address: string; amount: string }>;
  problems: string[];
}

export function usdcWatcher(deps: { ctx: CoreContext; rpc: SolanaRpc; payments: PaymentsProvider; cfg: UsdcConfig; log: FastifyBaseLogger }): UsdcWatcher {
  const { ctx, rpc, cfg, log } = deps;
  const watched: Watched = { account: cfg.account, owner: cfg.owner, mint: cfg.mint };
  let running: Promise<PassReport> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = true;
  let kicked = false;
  let lastStallAlert = 0;
  let loopOpts = { busyMs: 10_000, idleMs: 60_000 };

  async function ensureCursor() {
    await ctx.db.insert(schema.chainCursors).values({ account: cfg.account, updatedAt: ctx.now() }).onConflictDoNothing();
  }

  async function takeLease(): Promise<{ lastSignature: string | null } | null> {
    await ensureCursor();
    const now = ctx.now();
    const rows = await ctx.db
      .update(schema.chainCursors)
      .set({ leaseUntil: new Date(now.getTime() + LEASE_MS), updatedAt: now })
      .where(and(eq(schema.chainCursors.account, cfg.account), sql`(${schema.chainCursors.leaseUntil} IS NULL OR ${schema.chainCursors.leaseUntil} < ${now.toISOString()}::timestamptz)`))
      .returning({ lastSignature: schema.chainCursors.lastSignature });
    return rows[0] ?? null;
  }

  async function releaseLease(result: { ok: true } | { ok: false; error: string }) {
    const now = ctx.now();
    await ctx.db
      .update(schema.chainCursors)
      .set(result.ok ? { leaseUntil: null, lastSuccessAt: now, lastError: null, updatedAt: now } : { leaseUntil: null, lastError: result.error.slice(0, 1000), lastErrorAt: now, updatedAt: now })
      .where(eq(schema.chainCursors.account, cfg.account));
  }

  /** Signatures after `until`, oldest first. */
  async function newSignatures(until: string | null): Promise<Array<{ signature: string; slot: number }>> {
    const out: Array<{ signature: string; slot: number }> = [];
    let before: string | undefined;
    for (;;) {
      const page = await rpc.signaturesFor(cfg.account, { until: until ?? undefined, before, limit: PAGE });
      out.push(...page.map((p) => ({ signature: p.signature, slot: p.slot })));
      if (page.length < PAGE) break;
      before = page[page.length - 1]!.signature;
    }
    return out.reverse();
  }

  async function setStatus(signature: string, status: string, extra: { depositId?: string; note?: string } = {}) {
    await ctx.db
      .update(schema.chainTransfers)
      .set({ status, ...(extra.depositId ? { depositId: extra.depositId } : {}), ...(extra.note !== undefined ? { note: extra.note.slice(0, 2000) } : {}), updatedAt: ctx.now() })
      .where(eq(schema.chainTransfers.signature, signature));
  }

  const usd = (micro: bigint) => `${microToUsdcString(micro)} USDC`;

  async function unmatched(t: ParsedTransfer, why: string) {
    await setStatus(t.signature, 'unmatched', { note: why });
    await ctx.alerts.send({
      severity: 'critical',
      code: 'USDC_UNMATCHED',
      message: `${usd(t.amountMicro)} arrived in the Altitude account and was NOT credited: ${why}. Find the player (support email, the amount they were shown) and run \`ops usdc:credit ${t.signature} <email>\`, or send it back from Altitude and run \`ops usdc:refunded ${t.signature} <refund signature>\`.`,
      data: { signature: t.signature, amountMicro: t.amountMicro.toString(), from: t.counterparty, blockTime: t.blockTime?.toISOString() ?? null },
    });
  }

  /** Handle one transaction. Safe to run again for the same signature. */
  async function handle(signature: string, report: PassReport) {
    const [existing] = await ctx.db.select().from(schema.chainTransfers).where(eq(schema.chainTransfers.signature, signature));
    if (existing && existing.status !== 'received') return;

    const raw = await rpc.transaction(signature);
    if (!raw) throw new Error(`transaction ${signature} is not available at finalized commitment yet`);
    const t = parseTransfer(signature, raw, watched);
    report.read++;
    await ctx.db
      .insert(schema.chainTransfers)
      .values({
        signature,
        account: cfg.account,
        slot: t.slot,
        blockTime: t.blockTime,
        direction: t.direction,
        amountMicro: t.amountMicro,
        counterparty: t.counterparty,
        counterpartyTokenAccount: t.counterpartyTokenAccount,
        status: 'received',
        raw: raw as unknown as Record<string, unknown>,
        createdAt: ctx.now(),
        updatedAt: ctx.now(),
      })
      .onConflictDoNothing();

    for (const w of t.warnings) {
      await ctx.alerts.send({ severity: 'critical', code: 'USDC_ACCOUNT_WARNING', message: `${w} (transaction ${signature})`, data: { signature } });
    }

    if (t.failed || t.direction === 'none') {
      await setStatus(signature, 'ignored', { note: t.failed ? 'failed transaction: nothing moved' : 'no USDC moved in our account' });
      report.ignored++;
      return;
    }
    if (t.direction === 'out') {
      // Payouts are linked to their withdrawal by `ops wd:pay`; until then this is just money leaving.
      await setStatus(signature, 'outgoing', { note: `to ${t.counterparty ?? 'unknown'}` });
      report.outgoing++;
      await ctx.alerts.send({
        severity: 'warning',
        code: 'USDC_SENT',
        message: `${usd(t.amountMicro)} left the Altitude account to ${t.counterparty ?? 'an unknown owner'}. If it paid a withdrawal, run \`ops wd:pay <withdrawal id> ${signature}\`.`,
        data: { signature, to: t.counterparty },
      });
      return;
    }

    // Money in.
    const [already] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.providerRef, signature));
    if (already) {
      // Credited on an earlier pass that stopped before recording it.
      await setStatus(signature, already.status === 'succeeded' ? 'credited' : 'unmatched', { depositId: already.id, note: already.status === 'succeeded' ? undefined : `deposit ${already.id} is ${already.status}` });
      if (already.status === 'succeeded') report.credited++;
      else report.unmatched++;
      return;
    }
    if (t.counterparty && cfg.ignoreSenders.has(t.counterparty)) {
      await setStatus(signature, 'ignored', { note: `from ${t.counterparty} (USDC_IGNORE_SENDERS)` });
      report.ignored++;
      return;
    }
    const cents = microToCents(t.amountMicro);
    if (cents === null) {
      report.unmatched++;
      return unmatched(t, `the amount isn't a whole number of cents (${microToUsdcString(t.amountMicro)})`);
    }
    const candidates = await usdcDepositsMatching(ctx, cents, t.blockTime ?? ctx.now(), deps.payments.name);
    if (candidates.length !== 1) {
      report.unmatched++;
      return unmatched(t, candidates.length === 0 ? 'no open deposit asked for exactly this amount' : `${candidates.length} open deposits ask for this amount`);
    }
    const dep = candidates[0]!;
    const result = await creditDepositPayment(ctx, deps.payments, log, { depositId: dep.id, paymentId: signature, amountCents: cents, currency: 'USD' });
    if (result?.status === 'succeeded' && result.providerRef === signature) {
      await setStatus(signature, 'credited', { depositId: dep.id });
      report.credited++;
      log.info({ signature, depositId: dep.id, cents: cents.toString() }, 'USDC deposit credited');
      return;
    }
    // Claimed by another payment, or closed (account deleted): creditDepositPayment already alerted.
    await setStatus(signature, 'unmatched', { note: `deposit ${dep.id} could not take it (${result?.status ?? 'missing'}${result?.failureReason ? `: ${result.failureReason}` : ''}); send it back by hand` });
    report.unmatched++;
  }

  async function runPass(): Promise<PassReport> {
    const report: PassReport = { read: 0, credited: 0, unmatched: 0, ignored: 0, outgoing: 0, expired: 0 };
    const lease = await takeLease();
    if (!lease) return { ...report, skipped: 'lease held elsewhere' };
    try {
      // Anything recorded but not finished (a crash mid-transaction) first.
      const stuck = await ctx.db.select({ signature: schema.chainTransfers.signature }).from(schema.chainTransfers).where(eq(schema.chainTransfers.status, 'received'));
      for (const s of stuck) await handle(s.signature, report);

      const sigs = await newSignatures(lease.lastSignature);
      for (const s of sigs) {
        await handle(s.signature, report);
        await ctx.db
          .update(schema.chainCursors)
          .set({ lastSignature: s.signature, lastSlot: BigInt(s.slot), leaseUntil: new Date(ctx.now().getTime() + LEASE_MS), updatedAt: ctx.now() })
          .where(eq(schema.chainCursors.account, cfg.account));
      }
      report.expired = await expireUsdcDeposits(ctx, deps.payments.name);
      await releaseLease({ ok: true });
      return report;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error({ err: message }, 'USDC watcher pass failed');
      await releaseLease({ ok: false, error: message }).catch(() => {});
      await maybeStallAlert(message);
      throw err;
    }
  }

  async function maybeStallAlert(message: string) {
    const [cur] = await ctx.db.select().from(schema.chainCursors).where(eq(schema.chainCursors.account, cfg.account));
    const since = cur?.lastSuccessAt?.getTime() ?? 0;
    const now = ctx.now().getTime();
    if (now - since > STALL_ALERT_MS && now - lastStallAlert > 30 * 60_000) {
      lastStallAlert = now;
      await ctx.alerts.send({
        severity: 'critical',
        code: 'USDC_WATCHER_STALLED',
        message: `The USDC watcher hasn't completed a pass since ${cur?.lastSuccessAt?.toISOString() ?? 'it started'}: deposits are not being credited. Last error: ${message}`,
      });
    }
  }

  function pass(): Promise<PassReport> {
    if (running) return running;
    running = runPass().finally(() => {
      running = null;
    });
    return running;
  }

  async function openDeposits(): Promise<number> {
    const [r] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.deposits)
      .where(and(eq(schema.deposits.provider, deps.payments.name), eq(schema.deposits.status, 'pending')));
    return r?.n ?? 0;
  }

  function schedule(ms: number) {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(loop, ms);
    timer.unref?.();
  }

  async function loop() {
    timer = null;
    kicked = false;
    try {
      await pass();
    } catch {
      // logged and alerted in runPass
    }
    let delay = loopOpts.idleMs;
    try {
      if ((await openDeposits()) > 0) delay = loopOpts.busyMs;
    } catch {
      delay = loopOpts.busyMs;
    }
    schedule(kicked ? 0 : delay);
  }

  return {
    pass,
    kick() {
      kicked = true;
      if (!running && !stopped) schedule(0);
    },
    start(opts) {
      loopOpts = { ...loopOpts, ...opts };
      stopped = false;
      schedule(0);
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
    async status() {
      const [cur] = await ctx.db.select().from(schema.chainCursors).where(eq(schema.chainCursors.account, cfg.account));
      const last = cur?.lastSuccessAt ?? null;
      const lag = last ? Math.round((ctx.now().getTime() - last.getTime()) / 1000) : null;
      return {
        enabled: true,
        account: cfg.account,
        ok: lag !== null && lag * 1000 < STALL_ALERT_MS,
        lastSuccessAt: last?.toISOString() ?? null,
        lastError: cur?.lastError && (!cur.lastErrorAt || !last || cur.lastErrorAt > last) ? 'the last pass failed (see logs)' : null,
        lagSeconds: lag,
      };
    },
    async reconcile() {
      // Read the chain right after a pass, so both sides cover the same transactions; one retry if a
      // transfer landed in between.
      let result = await reconcileOnce();
      if (!result.ok) {
        await pass().catch(() => {});
        result = await reconcileOnce();
      }
      if (!result.ok) {
        await ctx.alerts.send({
          severity: 'critical',
          code: 'USDC_RECONCILE_MISMATCH',
          message: `USDC reconciliation found problems:\n- ${result.problems.join('\n- ')}`,
          data: { ...result, problems: undefined },
        });
      }
      return result;
    },
  };

  async function reconcileOnce(): Promise<ReconcileReport> {
    await pass();
    const problems: string[] = [];
    const onChain = (await rpc.tokenBalance(cfg.account)) ?? 0n;
    const [flows] = await ctx.db
      .select({
        inMicro: sql<string>`coalesce(sum(case when ${schema.chainTransfers.direction} = 'in' then ${schema.chainTransfers.amountMicro} else 0 end), 0)::text`,
        outMicro: sql<string>`coalesce(sum(case when ${schema.chainTransfers.direction} = 'out' then ${schema.chainTransfers.amountMicro} else 0 end), 0)::text`,
        matchedMicro: sql<string>`coalesce(sum(case when ${schema.chainTransfers.status} in ('credited', 'manual_credit') then ${schema.chainTransfers.amountMicro} else 0 end), 0)::text`,
        received: sql<number>`count(*) filter (where ${schema.chainTransfers.status} = 'received')::int`,
      })
      .from(schema.chainTransfers)
      .where(eq(schema.chainTransfers.account, cfg.account));
    const recorded = BigInt(flows!.inMicro) - BigInt(flows!.outMicro);
    if (recorded !== onChain) problems.push(`on-chain balance ${microToUsdcString(onChain)} USDC but recorded transfers add up to ${microToUsdcString(recorded)} USDC`);
    if (flows!.received > 0) problems.push(`${flows!.received} transfer(s) recorded but not finished`);
    const [credited] = await ctx.db
      .select({ cents: sql<string>`coalesce(sum(${schema.deposits.amountCents}), 0)::text` })
      .from(schema.deposits)
      .where(and(eq(schema.deposits.provider, deps.payments.name), eq(schema.deposits.status, 'succeeded')));
    const matchedCents = BigInt(flows!.matchedMicro) / 10_000n;
    if (BigInt(credited!.cents) !== matchedCents) {
      problems.push(`USDC deposits credited to players add up to ${credited!.cents} cents but the transfers matched to them add up to ${matchedCents} cents`);
    }
    const others = (await rpc.tokenAccountsByOwner(cfg.owner, cfg.mint)).filter((a) => a.address !== cfg.account && a.amount > 0n);
    for (const o of others) problems.push(`USDC sits in another token account of ours, which the watcher doesn't read: ${o.address} (${microToUsdcString(o.amount)} USDC)`);
    return {
      ok: problems.length === 0,
      onChainMicro: onChain.toString(),
      recordedMicro: recorded.toString(),
      creditedCents: credited!.cents,
      matchedCents: matchedCents.toString(),
      otherAccounts: others.map((o) => ({ address: o.address, amount: o.amount.toString() })),
      problems,
    };
  }
}
