/**
 * Favorites ("wants" in code and the API): products marked to find again. Signed in, it's kept with the account (GET and PUT
 * /me/wants), so it's the same on every device. Signed out, in this browser; those saves join the
 * account at sign-in and leave the browser, so the next person to use it doesn't see them.
 * A bookmark only: nothing about the odds reads it.
 */
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { WantList } from '../../api/types';
import { useApp } from '../../app/model';
import { browserWants, dropBrowserWants, keptInBrowser, setBrowserWant, subscribeWants } from './browserWants';

/** The server's WANT_CHANGE_MAX. */
const LOT = 100;

/** Changes go one at a time, in the order they were made: an add and its undo never arrive swapped. */
let last: Promise<unknown> = Promise.resolve();
let waiting = 0;
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  waiting++;
  const run = last.then(job, job).finally(() => void waiting--);
  last = run.catch(() => undefined);
  return run;
}

/** The account's list, after anything saved in this browser before signing in has joined it. */
async function loadWants(userId: string): Promise<WantList> {
  const mine = [...browserWants()];
  if (mine.length === 0) return api.wants();
  let list: WantList | null = null;
  for (let i = 0; i < mine.length; i += LOT) {
    list = await api.changeWants({ add: mine.slice(i, i + LOT), userId });
    // Only what the account now holds leaves the browser: a full list or a dropped request loses nothing.
    dropBrowserWants(list.keys);
  }
  return list!;
}

export interface Wants {
  has(key: string): boolean;
  toggle(key: string): void;
  /** False while the account's list is on its way: a tap then couldn't be told from its undo. */
  ready: boolean;
  /** Where a save goes. `visit`: this browser keeps nothing. */
  kept: 'account' | 'browser' | 'visit';
  /** Why the last tap didn't hold, if it was on this product and didn't. */
  problem(key: string): string | null;
  /** How many products on the list each pack holds, by pack id. Empty signed out. */
  packs: Record<string, number>;
}

const NONE: Record<string, number> = {};

export function useWants(): Wants {
  const id = useApp().user?.id ?? null;
  const qc = useQueryClient();
  const mine = useSyncExternalStore(subscribeWants, browserWants);
  const query = useQuery({ queryKey: ['wants', id], queryFn: () => inTurn(() => loadWants(id!)), enabled: id !== null, staleTime: 60_000 });
  // No answer (offline, an API from before want lists): saves stay in the browser and join later.
  const account = id === null ? undefined : query.data;
  const keys = useMemo<ReadonlySet<string>>(() => (account ? new Set(account.keys) : mine), [account, mine]);
  const [problem, setProblem] = useState<{ key: string; text: string } | null>(null);

  const toggle = useCallback(
    (key: string) => {
      setProblem(null);
      const want = !keys.has(key);
      if (!account) return setBrowserWant(key, want);
      const queryKey = ['wants', id];
      // A refetch already on its way would put the old list back.
      void qc.cancelQueries({ queryKey });
      qc.setQueryData<WantList>(queryKey, (l) => l && { ...l, keys: want ? [key, ...l.keys] : l.keys.filter((k) => k !== key) });
      inTurn(async () => {
        // Signed out (or in as someone else) before its turn came: not this account's change to make.
        if (!qc.getQueryData(queryKey)) return null;
        return api.changeWants({ ...(want ? { add: [key] } : { remove: [key] }), userId: id ?? undefined });
      }).then(
        (list) => {
          if (!list) return;
          if (want && !list.keys.includes(key)) setProblem({ key, text: 'Your favorites are full.' });
          if (waiting === 0) qc.setQueryData<WantList>(queryKey, (l) => l && list);
        },
        () => {
          setProblem({ key, text: "Couldn't save. Try again." });
          void qc.invalidateQueries({ queryKey });
          // Undone here too: the refetch may fail the same way.
          qc.setQueryData<WantList>(queryKey, (l) => l && { ...l, keys: want ? l.keys.filter((k) => k !== key) : [key, ...l.keys.filter((k) => k !== key)] });
        },
      );
    },
    [account, id, keys, qc],
  );

  return {
    has: (key) => keys.has(key),
    toggle,
    // Offline before the first answer: the save stays in this browser, as after a failed one.
    ready: id === null || !query.isPending || query.fetchStatus === 'paused',
    kept: account ? 'account' : keptInBrowser() ? 'browser' : 'visit',
    problem: (key) => (problem?.key === key ? problem.text : null),
    packs: account?.packs ?? NONE,
  };
}
