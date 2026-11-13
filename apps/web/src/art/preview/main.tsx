/**
 * Dev-only preview of the art port, laid out where the iOS screens put each piece so crops of
 * the iOS references can be diffed against it (see compare.mjs). Not part of the app bundle:
 * served by Vite at /src/art/preview/index.html?state=<state>.
 *
 *   pack      the pack page's hero: PackPanel 370×336 at (16, 116), the box 216 wide on it
 *   packs     the Packs shelf's middle box (Deuce), 217.08 wide at (92.46, 230)
 *   packs-her the same on the For Her shelf
 *   card      the collection item sheet's card (ItemFrontCard, 200 wide)
 *   bottles   every silhouette and cap, drawn
 *   boxes     every tier, both audiences, with and without a photo
 */
import { StrictMode, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../design/base.css';
import type { ItemCard, PackSummary, Rarity } from '../../api/types';
import { BottleArt } from '../BottleArt';
import { CAPS, SILHOUETTES, juiceForFamily } from '../bottle';
import { BottleThumb, continuousRectD, ItemFrontCard } from '../Cards';
import { hex } from '../color';
import { ItemVisual } from '../ItemVisual';
import { PackBox } from '../PackBox';
import { PackPanel } from '../PackPanel';
import { packTheme } from '../packTheme';
import fixture from './fixture.json';
import mock from './mock-items.json';

type Pack = Pick<PackSummary, 'id' | 'slug' | 'name' | 'tier' | 'audience' | 'topItems'>;
const packs = fixture.packs as unknown as Pack[];
const vault = fixture.vault as unknown as { rarity: Rarity; item: ItemCard }[];
const mockItems = mock as unknown as Record<string, { rarity: Rarity; item: ItemCard; top?: number }>;

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'bottles';
const still = q.get('sheen') === 'still';
const noPhoto = q.get('photo') === 'none';
const pack = (slug: string) => packs.find((p) => p.slug === slug)!;
const strip = (i: ItemCard): ItemCard => (noPhoto ? { ...i, imageUrl: null } : i);

const abs = (x: number, y: number, w: number, h?: number): CSSProperties => ({ position: 'absolute', left: x, top: y, width: w, height: h });

function Screen({ children, background }: { children: ReactNode; background?: string }) {
  return <div style={{ position: 'relative', width: 402, height: 874, overflow: 'hidden', background: background ?? 'var(--background)' }}>{children}</div>;
}

function PackHero() {
  const p = pack(q.get('pack') ?? 'daily-wear');
  const t = packTheme(p.tier, p.audience);
  return (
    <Screen>
      <div style={{ ...abs(16, 116, 370, 336), clipPath: `path('${continuousRectD(370, 336, 22)}')` }}>
        <PackPanel theme={t} spotRadius={260} />
        <PackBox pack={p} front={strip(p.topItems[0]!)} sheen={still ? 'still' : { idleDelay: 0 }} style={abs(77, 33, 216)} />
      </div>
    </Screen>
  );
}

function Shelf({ audience }: { audience: 'him' | 'her' }) {
  const p = pack(audience === 'her' ? 'her-minis' : 'minis');
  return (
    <Screen>
      <PackBox pack={p} front={strip(p.topItems[0]!)} heroes={p.topItems.map(strip)} rotatesHero={!q.has('norotate')} sheen={still ? 'still' : { idleDelay: 0 }} style={abs(92.46, 230, 217.08)} />
    </Screen>
  );
}

function Card() {
  const m = q.get('mock');
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  // A mock capture: the bottle iOS drew for that state and theme, where its sheet put the card.
  const v = m ? mockItems[`${m}-${dark ? 'dark' : 'light'}`]! : { ...vault[Number(q.get('i') ?? 0)]!, top: 156 };
  return (
    <Screen>
      <ItemFrontCard item={strip(v.item)} rarity={v.rarity} style={abs(101, Number(q.get('top') ?? v.top ?? 156), 200)} />
    </Screen>
  );
}

function Bottles() {
  return (
    <div style={{ background: '#111114', padding: 20, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
      {SILHOUETTES.map((s, i) => (
        <div key={s} style={{ width: 140, height: 140 / 0.72 }}>
          <BottleArt
            spec={{ silhouette: s, cap: CAPS[i % 5]!, juice: juiceForFamily(['amber', 'aquatic', 'woody', 'citrus', 'leather', 'floral'][i]), smoked: i === 4, fill: i === 2 ? 0.5 : 1 }}
          />
        </div>
      ))}
      {CAPS.map((c) => (
        <div key={c} style={{ width: 90, height: 125 }}>
          <BottleArt spec={{ silhouette: 'tower', cap: c, juice: hex(0xd9c08a), smoked: false, fill: 0.8 }} tilt={{ x: 0.5, y: 0 }} />
        </div>
      ))}
      {vault.map((v) => (
        <div key={v.item.id} style={{ width: 120, height: 170 }}>
          <ItemVisual item={{ ...v.item, imageUrl: null }} style={{ width: '100%', height: '100%' }} />
        </div>
      ))}
      {vault.map((v) => (
        <div key={`p-${v.item.id}`} style={{ width: 120, height: 170 }}>
          <ItemVisual item={v.item} reflection={0.3} glint={0.5} style={{ width: '100%', height: '100%' }} />
        </div>
      ))}
      {vault.map((v) => (
        <div key={`t-${v.item.id}`} style={{ width: 40 }}>
          <BottleThumb item={v.item} />
        </div>
      ))}
    </div>
  );
}

function Boxes() {
  return (
    <div style={{ background: '#000', padding: 20, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
      {packs.map((p) => (
        <div key={p.id} style={{ width: 150 }}>
          <PackBox pack={p} front={p.topItems[0]} sheen={{ idleDelay: 0 }} />
        </div>
      ))}
      {packs.map((p) => (
        <div key={`n-${p.id}`} style={{ width: 150 }}>
          <PackBox pack={p} />
        </div>
      ))}
    </div>
  );
}

const view =
  state === 'pack' ? <PackHero /> : state === 'packs' ? <Shelf audience="him" /> : state === 'packs-her' ? <Shelf audience="her" /> : state === 'card' ? <Card /> : state === 'boxes' ? <Boxes /> : <Bottles />;

createRoot(document.getElementById('root')!).render(<StrictMode>{view}</StrictMode>);
