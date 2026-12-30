/**
 * Port of RipModel.swift: the server side of one rip. Buys on entry, then sells, keeps or ships.
 * Owns the idempotency keys, so a retry after a dropped connection never double-charges: a key
 * is replaced only once the server has definitely refused (4xx), and reused otherwise.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, NETWORK_MESSAGE, api, newIdempotencyKey } from '../../api/client';
import { neverHappened, purchaseAttempt, readAttempt, saveAttempt, settleAttempt } from '../../lib/attempts';
import type { PackSummary, PullView, Shipment, Volatility } from '../../api/types';
import { cents, type Cents } from '../../lib/money';

export type Purchase =
  | { kind: 'idle' }
  | { kind: 'buying' }
  | { kind: 'bought'; pull: PullView }
  | { kind: 'failed'; error: ApiError };

export type Decision =
  | { kind: 'none' }
  | { kind: 'working'; what: 'sell' | 'vault' | 'again' }
  | { kind: 'sold'; amount: Cents }
  | { kind: 'vaulted' }
  | { kind: 'shipped' }
  | { kind: 'failed'; error: ApiError };

const asApiError = (e: unknown): ApiError => (e instanceof ApiError ? e : new ApiError(0, 'NETWORK', NETWORK_MESSAGE));

export interface RipModel {
  purchase: Purchase;
  decision: Decision;
  pull: PullView | null;
  purchaseError: ApiError | null;
  /** Buy once, from idle only (the stage opening, or Rip another after reset). */
  buy(): Promise<void>;
  /** Try a failed purchase again (Try again), reusing the key unless the server refused. */
  retry(): Promise<void>;
  sell(): Promise<Decision>;
  keep(): Promise<Decision>;
  markShipped(res: { shipment: Shipment; pull: PullView; balance: Cents }): void;
  clearDecisionError(): void;
  /** The sell offer's window ran out: fetch the pull so the button shows, and sell sends, the new offer. */
  refreshOffer(): Promise<void>;
  reset(): void;
}

/** What a purchase asked for, kept until its answer is seen (lib/attempts.ts). */
interface PurchaseRequest {
  packId: string;
  priceCents: string;
  volatility: Volatility;
  oddsVersion: string | null;
  offerVersion: string | null;
}

export function useRipModel(pack: PackSummary, onBalance: (b: Cents) => void, onHoldingsChanged: () => void, volatility: Volatility = 'classic', userId: string | null = null): RipModel {
  const [purchase, setPurchaseState] = useState<Purchase>({ kind: 'idle' });
  const [decision, setDecisionState] = useState<Decision>({ kind: 'none' });
  // Mirrors of the state for the async flows (and the double-tap guard).
  const purchaseRef = useRef(purchase);
  const decisionRef = useRef(decision);
  // The app's callbacks change with every balance; the flows read the latest through refs.
  const onBalanceRef = useRef(onBalance);
  onBalanceRef.current = onBalance;
  const onHoldingsRef = useRef(onHoldingsChanged);
  onHoldingsRef.current = onHoldingsChanged;
  const purchaseKey = useRef(newIdempotencyKey('purchase'));
  const sellKey = useRef(newIdempotencyKey('sell'));
  // Closed before the answer came: nobody saw it, so it stays unsettled.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const setPurchase = useCallback((p: Purchase) => {
    purchaseRef.current = p;
    setPurchaseState(p);
  }, []);
  const setDecision = useCallback((d: Decision) => {
    decisionRef.current = d;
    setDecisionState(d);
  }, []);

  const currentPull = () => (purchaseRef.current.kind === 'bought' ? purchaseRef.current.pull : null);
  const mayDecide = () => decisionRef.current.kind === 'none' || decisionRef.current.kind === 'failed';

  /** The odds the player was shown for this level (sent so the server refuses if they changed). */
  const shown = pack.volatilities?.find((v) => v.id === volatility);
  const oddsVersion = shown?.oddsVersion ?? null;
  /** The price, odds and item values shown for this level (absent from an older server: then unsent). */
  const offerVersion = shown?.offerVersion ?? null;

  const purchaseFrom = useCallback(async (from: readonly Purchase['kind'][]) => {
    if (!from.includes(purchaseRef.current.kind)) return;
    setPurchase({ kind: 'buying' });
    const what = purchaseAttempt(pack.id, userId ?? '');
    const send = async (key: string, request: PurchaseRequest) => {
      if (userId) saveAttempt<PurchaseRequest>(what, { key, userId, request, since: Date.now() });
      try {
        const res = await api.purchase(request.packId, request.priceCents, key, request.volatility, request.oddsVersion, request.offerVersion, userId);
        if (here.current) settleAttempt(what, userId ?? undefined);
        return res;
      } catch (e) {
        // Settled only when the server refused this very request: nothing was bought, and the next
        // try is new. A dropped connection, a 5xx or a session that ended may follow a completed
        // purchase, so asking again sends the same request and gets that same pull back.
        if (neverHappened(asApiError(e))) {
          settleAttempt(what, userId ?? undefined);
          purchaseKey.current = newIdempotencyKey('purchase');
        }
        throw e;
      }
    };
    try {
      // An earlier rip of this pack whose answer never got here (a refresh, Back, a lost signal):
      // that one first, as it was asked. Already kept, sold or shipped, or never bought: a new one.
      // (If players can pick the odds on the web again: an old request with other odds must not be sent.)
      const before = readAttempt<PurchaseRequest>(what, userId);
      let res: Awaited<ReturnType<typeof api.purchase>> | null = null;
      if (before && before.key !== purchaseKey.current) {
        res = await send(before.key, before.request).catch((e: unknown) => {
          if (neverHappened(asApiError(e))) return null;
          throw e;
        });
        if (res && res.pull.status !== 'revealed') res = null;
      }
      res ??= await send(purchaseKey.current, { packId: pack.id, priceCents: pack.priceCents, volatility, oddsVersion, offerVersion });
      setPurchase({ kind: 'bought', pull: res.pull });
      onBalanceRef.current(cents(res.balanceCents));
    } catch (e) {
      setPurchase({ kind: 'failed', error: asApiError(e) });
    }
  }, [pack.id, pack.priceCents, volatility, oddsVersion, offerVersion, userId, setPurchase]);
  const buy = useCallback(() => purchaseFrom(['idle']), [purchaseFrom]);
  const retry = useCallback(() => purchaseFrom(['failed']), [purchaseFrom]);

  /**
   * Refused because it was already decided: sold, kept or shipped on another phone or tab, or by a tap
   * whose answer was lost. Then that is the outcome, said as one, never an error over dead buttons.
   */
  const settleElsewhere = async (pull: PullView, error: ApiError): Promise<Decision> => {
    let d: Decision = { kind: 'failed', error };
    if (error.code === 'INVALID_STATE') {
      const fresh = await api.pull(pull.id).catch(() => null);
      if (fresh && fresh.status !== 'revealed') {
        setPurchase({ kind: 'bought', pull: fresh });
        if (fresh.status === 'sold') d = { kind: 'sold', amount: cents(fresh.soldForCents ?? '0') };
        else if (fresh.status === 'vaulted') d = { kind: 'vaulted' };
        else d = { kind: 'shipped' };
        onHoldingsRef.current();
      }
    }
    setDecision(d);
    return d;
  };

  const sell = useCallback(async (): Promise<Decision> => {
    const pull = currentPull();
    if (!pull || !mayDecide()) return decisionRef.current;
    setDecision({ kind: 'working', what: 'sell' });
    try {
      const res = await api.sell(pull.id, pull.buyback.offerCents, sellKey.current);
      setPurchase({ kind: 'bought', pull: res.pull });
      const d: Decision = { kind: 'sold', amount: cents(res.soldForCents) };
      setDecision(d);
      onBalanceRef.current(cents(res.balanceCents));
      return d;
    } catch (e) {
      const error = asApiError(e);
      if (error.isDefiniteRefusal) sellKey.current = newIdempotencyKey('sell');
      if (error.code === 'PRICE_CHANGED') {
        // The offer window rolled over: show the new number and let them confirm again.
        const fresh = await api.pull(pull.id).catch(() => null);
        if (fresh) setPurchase({ kind: 'bought', pull: fresh });
      }
      return settleElsewhere(pull, error);
    }
  }, [setDecision, setPurchase]);

  const keep = useCallback(async (): Promise<Decision> => {
    const pull = currentPull();
    if (!pull || !mayDecide()) return decisionRef.current;
    setDecision({ kind: 'working', what: 'vault' });
    try {
      const res = await api.keep(pull.id);
      setPurchase({ kind: 'bought', pull: res.pull });
      const d: Decision = { kind: 'vaulted' };
      setDecision(d);
      onHoldingsRef.current();
      return d;
    } catch (e) {
      return settleElsewhere(pull, asApiError(e));
    }
  }, [setDecision, setPurchase]);

  const markShipped = useCallback(
    (res: { pull: PullView; balance: Cents }) => {
      setPurchase({ kind: 'bought', pull: res.pull });
      setDecision({ kind: 'shipped' });
      onBalanceRef.current(res.balance);
      onHoldingsRef.current();
    },
    [setDecision, setPurchase],
  );

  const clearDecisionError = useCallback(() => {
    if (decisionRef.current.kind === 'failed') setDecision({ kind: 'none' });
  }, [setDecision]);

  const refreshOffer = useCallback(async () => {
    const pull = currentPull();
    if (!pull || !mayDecide()) return;
    const fresh = await api.pull(pull.id).catch(() => null);
    const now = currentPull();
    if (!fresh || !now || fresh.id !== now.id || !mayDecide()) return;
    if (fresh.buyback.offerCents === now.buyback.offerCents && fresh.buyback.nextChangeAt === now.buyback.nextChangeAt) return;
    if (fresh.buyback.offerCents !== now.buyback.offerCents) sellKey.current = newIdempotencyKey('sell');
    setPurchase({ kind: 'bought', pull: fresh });
  }, [setPurchase]);

  const reset = useCallback(() => {
    setPurchase({ kind: 'idle' });
    setDecision({ kind: 'none' });
    purchaseKey.current = newIdempotencyKey('purchase');
    sellKey.current = newIdempotencyKey('sell');
  }, [setDecision, setPurchase]);

  return {
    purchase,
    decision,
    pull: purchase.kind === 'bought' ? purchase.pull : null,
    purchaseError: purchase.kind === 'failed' ? purchase.error : null,
    buy,
    retry,
    sell,
    keep,
    markShipped,
    clearDecisionError,
    refreshOffer,
    reset,
  };
}
