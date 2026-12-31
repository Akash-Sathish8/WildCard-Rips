/**
 * Development only: the rip on its own page, for apps/web/parity (the iOS side is
 * DEMO_SCREEN=rip-stage). Served by Vite at /src/features/rip/preview/index.html.
 *
 *   ?pack=<slug>       the pack (default niche-reserve)
 *   &item=<key>        the bottle the draw lands on (its photo's file name, e.g. creed-aventus-edp-250-2010)
 *   &rarity=<rarity>   the pull's tier (default: the item's own in that pack)
 *   &freeze=<seconds>  hold the vault opening at that moment (DEMO_FREEZE_AT)
 *   &stage=error|sold|vaulted   as DEMO_RIP_STAGE
 *   &balance=<cents>  the stand-in balance (default 100000), for many packs in a row
 *   &screen=vault      just the vault (VaultOpeningDemo), no top bar or panel
 *   &photo=<path|url>  show this dev photo for the pull (docs/bottle-images.json `path`, or a full CDN URL)
 *   &finish=steel|bronze|gold|obsidian   the vault's metal on screen=vault (default: the pack's)
 *
 * Like the iOS demo it runs against a stand-in server: nothing is bought for real. The pack and
 * the bottle come from the API's catalog (read-only); the purchase, sale and keep are answered
 * here, the way MockAPIClient answers them, with the mock's $1,000 balance.
 */
import { offerKey } from '../../../lib/volatility';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { modelOf, pictured } from '../../../art/items3d';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../../design/base.css';
import '../../../design/components.css';
import '../../../app/shell.css';
import { ApiError, api } from '../../../api/client';
import type { ItemCard, Me, PackDetail, PackSummary, PullView, Rarity } from '../../../api/types';
import { AppProvider } from '../../../app/model';
import { applyParity } from '../../../app/parity';
import { formatMoney } from '../../../lib/money';
import { frozenEpochDate } from '../../vault/demo';
import { VaultOpening } from '../../vault/VaultOpening';
import { FINISHES, vaultFinishFor, type VaultFinish } from '../../vault/metrics';
import { RipStage } from '../RipStage';

if (!import.meta.env.DEV) throw new Error('The rip preview is development only.');
applyParity();
document.documentElement.dataset.ripPreview = '';

const q = new URLSearchParams(location.search);
const slug = q.get('pack') ?? 'niche-reserve';
const itemKey = q.get('item');
const forcedRarity = q.get('rarity') as Rarity | null;
const stage = q.get('stage');
const screen = q.get('screen') ?? 'rip';
const frozen = q.has('freeze');

/** MockCatalog.rarity(fmv:price:). */
function rarityOf(fmv: bigint, price: bigint): Rarity {
  const x = (fmv * 100n) / (price > 0n ? price : 1n);
  if (x < 50n) return 'common';
  if (x < 100n) return 'uncommon';
  if (x < 200n) return 'rare';
  if (x < 500n) return 'epic';
  return 'legendary';
}

const keyOf = modelOf;

interface Pick {
  pack: PackSummary;
  item: ItemCard;
  rarity: Rarity;
}

const allOdds = (p: PackSummary) => api.packWithAllOdds(p.id, offerKey(p));

async function resolve(): Promise<Pick> {
  const { packs } = await api.packs();
  // The named pack when it has the bottle (MockAPIClient draws from DEMO_PACK), else the first that does.
  const named = packs.find((p) => p.slug === slug) ?? packs[0]!;
  let detail: PackDetail | null = await allOdds(named);
  if (itemKey && !detail.odds.some((o) => keyOf(o.item) === itemKey)) {
    detail = null;
    for (const p of packs) {
      const d = await allOdds(p);
      if (d.odds.some((o) => keyOf(o.item) === itemKey)) {
        detail = d;
        break;
      }
    }
  }
  if (!detail) detail = await allOdds(named);
  const pool = [...detail.odds].sort((a, b) => Number(BigInt(b.item.fmvCents) - BigInt(a.item.fmvCents)));
  const row = (itemKey && pool.find((o) => keyOf(o.item) === itemKey)) || pool[0]!;
  const rarity = forcedRarity ?? rarityOf(BigInt(row.item.fmvCents), BigInt(detail.priceCents));
  // &model=<id>: show this 3D model for the pull (a local DB seeded without IMAGE_BASE_URL names none).
  const model = q.get('model');
  const item = model ? { ...row.item, ...pictured(model) } : row.item;
  return { pack: detail, item, rarity };
}

/** A stand-in server for the rip (MockAPIClient's rules), so the preview never buys anything. */
function installMock(pick: Pick) {
  let balance = stage === 'error' ? 0n : BigInt(q.get('balance') ?? 100_000);
  const created = frozen ? frozenEpochDate() : new Date();
  const price = BigInt(pick.pack.priceCents);
  const fmv = BigInt(pick.item.fmvCents);
  const latency = () => new Promise((r) => setTimeout(r, 350));
  let pull: PullView | null = null;
  const offer = () => {
    const elapsed = ((frozen ? frozenEpochDate() : new Date()).getTime() - created.getTime()) / 1000;
    const full = elapsed < 120;
    const bps = full ? 10_000 : elapsed < 86_520 ? 9_000 : 8_000;
    return {
      available: true,
      offerCents: String((fmv * BigInt(bps)) / 10_000n),
      bps,
      nextChangeAt: bps === 8_000 ? null : new Date(created.getTime() + (full ? 120 : 86_520) * 1000).toISOString(),
      nextBps: full ? 9_000 : bps === 9_000 ? 8_000 : null,
    };
  };
  const me = api.me;
  api.me = async () => {
    const real: Me = await me().catch(() => ({ user: null, fairness: null }) as unknown as Me);
    return { ...real, balanceCents: String(balance) };
  };
  api.purchase = async () => {
    await latency();
    if (balance < price) throw new ApiError(402, 'INSUFFICIENT_FUNDS', 'Not enough balance for this pack.');
    balance -= price;
    pull = {
      id: 'preview-pull',
      packId: pick.pack.id,
      packName: pick.pack.name,
      status: 'revealed',
      priceCents: String(price),
      fmvAtRevealCents: String(fmv),
      rarity: pick.rarity,
      item: pick.item,
      buyback: offer(),
      fairness: {
        serverSeedHash: '0'.repeat(64),
        clientSeed: 'preview',
        nonce: 0,
        hmacHex: '0'.repeat(64),
        roll: '0',
        totalWeight: '1',
        selectedIndex: 0,
        serverSeed: null,
        poolSize: 1,
        selectedItemId: pick.item.id,
      },
      createdAt: created.toISOString(),
      soldForCents: null,
    };
    return { pull, balanceCents: String(balance), replayed: false };
  };
  api.sell = async () => {
    await latency();
    const amount = BigInt(offer().offerCents);
    balance += amount;
    pull = { ...pull!, status: 'sold', soldForCents: String(amount) };
    return { pull, balanceCents: String(balance), soldForCents: String(amount) };
  };
  api.keep = async () => {
    await latency();
    pull = { ...pull!, status: 'vaulted' };
    return { pull };
  };
  api.pull = async () => {
    await latency();
    return { ...pull!, buyback: offer() };
  };
}

function Preview() {
  const [pick, setPick] = useState<Pick | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    // Once: Strict Mode runs this twice, and a second stand-in server never saw the purchase.
    if (asked.current) return;
    asked.current = true;
    resolve()
      .then((p) => {
        installMock(p);
        setPick(p);
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);
  if (error) return <p style={{ color: '#fff', padding: 24 }}>{error}</p>;
  if (!pick) return null;
  if (screen === 'vault') {
    return (
      <div style={{ position: 'fixed', inset: 0 }}>
        <VaultOpening item={pick.item} rarity={pick.rarity} finish={(FINISHES as Record<string, VaultFinish>)[q.get('finish') ?? ''] ?? vaultFinishFor(pick.pack)} standalone />
      </div>
    );
  }
  return (
    <QueryClientProvider client={new QueryClient()}>
      <AppProvider>
        <RipStage pack={pick.pack} userId={null} onClose={() => console.info('close')} onNeedFunds={() => console.info('add funds', formatMoney(0n))} />
      </AppProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
