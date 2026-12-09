/**
 * The Packs tab's state, shared by both surfaces (surface/phone/PhonePacks, surface/desk/DeskPacks):
 * the shelves (For Him, For Her, Vault), the picked shelf and category (remembered, deep-linkable
 * with ?shelf=), the pack in focus, and opening a pack (not a Coming soon one).
 */
import { startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { PackSummary } from '../../api/types';
import { shelfGroups, shelfKey, shelvesFor, useComingSoon, usePacks } from '../../lib/categories';
import { changeLook, isVanity, usePackLook } from '../../lib/look';

const SHELF_KEY = 'packs.shelf';
/** The Vault tab's key in `packs.shelf`, and the unisex shelf id it folds in. */
export const VAULT = 'vault';
/** The category last picked on each shared shelf (packs.category.her = "makeup:her"). */
const categoryKey = (group: string) => `packs.category.${group}`;
/** Before shelves came from categories, the tab was "him" or "her" under this key (and ?audience=). */
const LEGACY_KEY = 'packs.audience';
/** The pack in the middle, kept while the tab is open so coming back from a pack lands on it (as the NavigationStack does). */
let rememberedFocus: string | null = null;

const legacyShelf = (audience: string | null) => (audience === 'him' || audience === 'her' ? `fragrances:${audience}` : null);

/**
 * The picked shelf (`${categoryId}:${shelfId}`), remembered like @AppStorage("packs.shelf"), with
 * `?shelf=fragrances:her` (or the older `?audience=her`) as a deep link that also sticks. Null
 * until something was picked: the first shelf then.
 */
function useShelfKey(): [string | null, (key: string) => void] {
  const [params, setParams] = useSearchParams();
  const linked = params.get('shelf') ?? legacyShelf(params.get('audience'));
  const [key, setKeyState] = useState<string | null>(() => {
    if (linked) return linked;
    try {
      return localStorage.getItem(SHELF_KEY) ?? legacyShelf(localStorage.getItem(LEGACY_KEY));
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (!key) return;
    try {
      localStorage.setItem(SHELF_KEY, key);
    } catch {
      // Private mode: the shelf just isn't remembered.
    }
  }, [key]);
  const setKey = useCallback(
    (k: string) => {
      setKeyState(k);
      // Keep a deep link honest if the page was opened with one.
      if (params.has('shelf') || params.has('audience')) {
        setParams(
          (p) => {
            p.delete('audience');
            p.set('shelf', k);
            return p;
          },
          { replace: true },
        );
      }
    },
    [params, setParams],
  );
  return [key, setKey];
}

export function usePacksScreen() {
  const navigate = useNavigate();
  const [picked, setPicked] = useShelfKey();
  const [focused, setFocusedState] = useState<string | null>(rememberedFocus);
  const setFocused = useCallback((id: string | null) => {
    rememberedFocus = id;
    // Mid-swipe: rendered as a transition, so it yields to the frames of the swipe.
    startTransition(() => setFocusedState(id));
  }, []);
  const [addingFunds, setAddingFunds] = useState(false);
  const packs = usePacks();

  const all = useMemo(() => packs.data?.packs ?? [], [packs.data]);
  const tabs = useMemo(() => shelvesFor(packs.data?.categories ?? [], all), [packs.data, all]);
  // The top switch is one tab per shelf (For Him, For Her); a shelf several categories share
  // gets a category row under it (Fragrances, Makeup, Bags). The unisex Vault shelf folds into the
  // Vault tab, which holds every pack (behind the `vault` flag).
  const allGroups = useMemo(() => shelfGroups(tabs), [tabs]);
  const groups = useMemo(() => allGroups.filter((g) => g.id !== VAULT), [allGroups]);
  const vaultOn = !!packs.data?.features?.vault || allGroups.length > groups.length;
  const inVault = vaultOn && picked === VAULT;
  const tab = inVault ? null : (tabs.find((t) => t.key === picked && !t.key.endsWith(`:${VAULT}`)) ?? groups[0]?.tabs[0] ?? null);
  const group = groups.find((g) => g.tabs.some((t) => t.key === tab?.key)) ?? null;
  useEffect(() => {
    if (!group || group.tabs.length < 2 || !tab) return;
    try {
      localStorage.setItem(categoryKey(group.id), tab.key);
    } catch {
      // Private mode: not remembered.
    }
  }, [group, tab]);
  const pickGroup = (id: string) => {
    if (id === VAULT) {
      if (inVault) return;
      changeLook('dark', () => setPicked(VAULT));
      return;
    }
    const g = groups.find((x) => x.id === id);
    if (!g || (g === group && !inVault)) return;
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(categoryKey(g.id));
    } catch {
      remembered = null;
    }
    pickShelf((g.tabs.find((t) => t.key === remembered) ?? g.tabs[0]!).key);
  };
  const shelf = useMemo(() => (tab ? all.filter((p) => shelfKey(p) === tab.key) : []), [all, tab]);
  const current = shelf.find((p) => p.id === focused) ?? shelf[0] ?? null;
  const index = current ? shelf.indexOf(current) : 0;
  // For Her turns the tab to the vanity look; For Him stays the brand's dark.
  usePackLook(inVault ? undefined : shelf[0]?.palette);

  const pickShelf = (key: string) => {
    if (key === tab?.key && !inVault) return;
    const next = all.find((p) => shelfKey(p) === key);
    // The old shelf cross-fades into the new one when the look changes with it.
    changeLook(isVanity(next?.palette) ? 'vanity' : 'dark', () => {
      // A new shelf starts at its first pack.
      setFocused(null);
      setPicked(key);
    });
  };
  const soon = useComingSoon();
  const open = (p: PackSummary) => {
    if (!soon(p.categoryId)) navigate(`/packs/${p.slug}`);
  };

  const shelfTabs = [...groups.map((g) => ({ key: g.id, label: g.label })), ...(vaultOn ? [{ key: VAULT, label: 'Vault' }] : [])];
  const showShelfSwitch = groups.length + (vaultOn ? 1 : 0) > 1 && (group !== null || inVault);
  const categoryTabs = !inVault && group && group.tabs.length > 1 && tab ? group.tabs.map((t) => ({ key: t.key, label: t.category })) : null;
  return {
    packs,
    all,
    groups,
    group,
    tab,
    vaultOn,
    inVault,
    shelf,
    current,
    index,
    setFocused,
    pickGroup,
    pickShelf,
    open,
    soon,
    shelfTabs,
    showShelfSwitch,
    shelfValue: inVault ? VAULT : (group?.id ?? ''),
    categoryTabs,
    addingFunds,
    setAddingFunds,
  };
}

export type PacksScreen = ReturnType<typeof usePacksScreen>;
