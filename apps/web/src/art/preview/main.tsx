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
 *   boxes     every tier, both palettes, with and without a photo
 */
import { StrictMode, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { canQuickLook, viewBottleInAR } from '../ar/quicklook';
import { loadImage } from '../images';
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
import { PRODUCT_KINDS } from '../products/productSpec';
import fixture from './fixture.json';
import { legacyItem, legacyPack } from './legacy';
import mock from './mock-items.json';

type Pack = Pick<PackSummary, 'id' | 'slug' | 'name' | 'tier' | 'palette' | 'topItems'>;
const packs: Pack[] = (fixture.packs as unknown as Parameters<typeof legacyPack>[0][]).map(legacyPack);
const vault = (fixture.vault as unknown as { rarity: Rarity; item: ItemCard }[]).map((v) => ({ ...v, item: legacyItem(v.item) }));
const mockItems = Object.fromEntries(
  Object.entries(mock as unknown as Record<string, { rarity: Rarity; item: ItemCard; top?: number }>).map(([k, v]) => [k, { ...v, item: legacyItem(v.item) }]),
);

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
  const t = packTheme(p.tier, p.palette);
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
  // A mock capture: the bottle iOS drew for that state (the app is dark only), where its sheet put the card.
  const v = m ? mockItems[`${m}-dark`]! : { ...vault[Number(q.get('i') ?? 0)]!, top: 156 };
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
  // Each shelf on its own page colour: For Him on Vault Black, For Her on blush.
  const row = (list: typeof packs, background: string) => (
    <div style={{ background, padding: 20, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
      {list.map((p) => (
        <div key={p.id} style={{ width: 150 }}>
          <PackBox pack={p} front={p.topItems[0]} sheen={{ idleDelay: 0 }} />
        </div>
      ))}
      {list.map((p) => (
        <div key={`n-${p.id}`} style={{ width: 150 }}>
          <PackBox pack={p} />
        </div>
      ))}
    </div>
  );
  return (
    <>
      {row(packs.filter((p) => p.palette !== 'rose'), '#000')}
      {row(packs.filter((p) => p.palette === 'rose'), '#F7E9E6')}
    </>
  );
}

/**
 * `glass`: real dev photos drawn as glass on a dark stage, side by side with the flat photo.
 *   &photos=<path,path>  dev photo paths (docs/bottle-images.json `path`), served at /dev-img/bottles/
 *   &tilt=<-1…1>  &glint=<0…1>  &tint=<rrggbb>  &disp=<0…1>
 */
function GlassBench() {
  const paths = (q.get('photos') ?? 'dev/chanel-bleu-de-chanel-edp-100.226d8dc9fb.png').split(',');
  const tilt = { x: Number(q.get('tilt') ?? 0), y: 0 };
  const glint = q.has('glint') ? Number(q.get('glint')) : null;
  const tint = q.get('tint') ?? 'f5c542';
  const env: [number, number, number] = [0, 2, 4].map((i) => parseInt(tint.slice(i, i + 2), 16) / 255) as [number, number, number];
  const glass = { env, envStrength: 1, dispersion: Number(q.get('disp') ?? 0) };
  const base = vault[0]!.item;
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#07120c', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, padding: 16 }}>
      {paths.flatMap((path, i) => {
        const item: ItemCard = { ...base, id: `glass-${i}`, imageUrl: `/dev-img/bottles/${path}` };
        return [false, true].map((on) => (
          <div key={`${i}-${on}`} style={{ position: 'relative', height: 360 }}>
            <ItemVisual item={item} tilt={tilt} glint={glint} glass={on ? glass : null} style={{ width: '100%', height: '100%' }} />
            <div style={{ position: 'absolute', top: 0, left: 0, color: '#8a9', font: '11px system-ui' }}>{on ? 'glass' : 'flat'}</div>
          </div>
        ));
      })}
    </div>
  );
}

/**
 * `ar`: a dev photo and a View in AR button (iPhone/iPad Safari: AR Quick Look).
 *   &photo=<path>  dev photo path (docs/bottle-images.json `path`)   &ml=<size>
 */
function ARBench() {
  const path = q.get('photo') ?? 'dev/chanel-bleu-de-chanel-edp-100.226d8dc9fb.png';
  const [status, setStatus] = useState(canQuickLook() ? 'Quick Look available' : 'No Quick Look on this browser');
  const go = async () => {
    setStatus('Building…');
    const image = await loadImage(`/dev-img/bottles/${path}`);
    const ok = image !== null && (await viewBottleInAR({ image, heightCm: Number(q.get('cm') ?? 13) }));
    setStatus(ok ? 'Opened' : 'Failed');
  };
  // &auto=1: start on load (simulator checks, where nothing can tap).
  useEffect(() => {
    if (q.get('auto') === '1') void go();
    // Once.
  }, []);
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: '#111', color: '#ddd', font: '16px system-ui' }}>
      <div style={{ display: 'grid', gap: 16, justifyItems: 'center' }}>
        <img src={`/dev-img/bottles/${path}`} alt="" style={{ height: 260 }} />
        <button id="ar" type="button" onClick={() => void go()} style={{ font: '17px system-ui', padding: '12px 22px' }}>
          View in AR
        </button>
        <div id="status">{status}</div>
      </div>
    </div>
  );
}

/** ?state=products: every product art kind and variant, drawn (no photos), on the card stage and bare. */
function Products() {
  const kinds = PRODUCT_KINDS;
  const variants: Record<string, string[]> = { watch: ['round', 'square', 'tonneau'], bag: ['tote', 'satchel', 'clutch', 'bucket'], lipstick: ['classic', 'slim'], compact: ['round', 'square'], sneaker: ['low', 'high'], ring: ['solitaire', 'band', 'halo'] };
  const item = (kind: string, variant: string, i: number): ItemCard => ({
    id: `${kind}-${variant}`, categoryId: kind, title: `${kind} ${variant}`, subtitle: variant, badges: [], facts: [], imageUrl: null, imageCredit: null, fmvCents: '10000',
    display: { brand: 'Maison', name: `${kind[0]!.toUpperCase()}${kind.slice(1)} ${variant}`, detail: variant, highlight: null, scale: 0.9, heightCm: null, art: { kind, hints: { variant, seed: `${kind}${i}` } } },
  });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: 16, background: 'var(--background)' }}>
      {kinds.map((k) => (
        <div key={k} style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>
          {variants[k]!.map((v, i) => (
            <div key={v} style={{ width: 110 }}>
              <ItemFrontCard item={item(k, v, i)} rarity={(['common', 'rare', 'epic', 'legendary'] as Rarity[])[i % 4]!} />
            </div>
          ))}
          {variants[k]!.slice(0, 2).map((v, i) => (
            <div key={`bare-${v}`} style={{ width: 60, height: 84 }}>
              <ItemVisual item={item(k, v, i + 7)} style={{ width: '100%', height: '100%' }} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const view =
  state === 'ar' ? <ARBench /> : state === 'glass' ? <GlassBench /> : state === 'pack' ? <PackHero /> : state === 'packs' ? <Shelf audience="him" /> : state === 'packs-her' ? <Shelf audience="her" /> : state === 'card' ? <Card /> : state === 'boxes' ? <Boxes /> : state === 'products' ? <Products /> : <Bottles />;

createRoot(document.getElementById('root')!).render(<StrictMode>{view}</StrictMode>);
