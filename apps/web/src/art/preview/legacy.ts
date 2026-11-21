/**
 * The preview fixtures (fixture.json, mock-items.json) were captured before item cards carried
 * `display` and packs a `palette`. These fill both in from the fragrance facts, the way the
 * fragrance plug-in does on the server, so the fixtures don't need recapturing.
 */
import type { ItemCard, ItemDisplay, PackSummary } from '../../api/types';

const fact = (item: ItemCard, label: string) => item.facts.find((f) => f.label.toLowerCase() === label.toLowerCase())?.value ?? null;

function displayFromFacts(item: ItemCard): ItemDisplay {
  const brand = fact(item, 'Brand');
  const name = fact(item, 'Fragrance') ?? item.title;
  const ml = Number.parseInt(fact(item, 'Size') ?? '', 10);
  const condition = fact(item, 'Condition');
  const fillMatch = condition?.match(/(\d+)%/);
  const discontinued = item.badges.includes('Discontinued');
  const highlight = discontinued ? (item.badges.find((b) => b.endsWith(' batch')) ?? 'Discontinued') : condition && condition !== 'Sealed' ? condition.split(',')[0]! : null;
  return {
    brand,
    name,
    detail: item.subtitle || null,
    highlight,
    scale: Number.isNaN(ml) ? 0.85 : ml <= 15 ? 0.5 : ml <= 35 ? 0.66 : ml <= 60 ? 0.78 : ml <= 110 ? 0.9 : ml <= 150 ? 1 : 1.1,
    heightCm: null,
    art: {
      kind: 'bottle',
      hints: { seed: `${brand ?? item.title}|${fact(item, 'Fragrance') ?? ''}`, family: (fact(item, 'Family') ?? '').toLowerCase(), fill: fillMatch ? Number(fillMatch[1]) / 100 : 1, travel: !Number.isNaN(ml) && ml <= 15 },
    },
  };
}

export function legacyItem(item: ItemCard): ItemCard {
  return item.display ? item : { ...item, display: displayFromFacts(item) };
}

type LegacyPack = Pick<PackSummary, 'id' | 'slug' | 'name' | 'tier' | 'topItems'> & { audience?: string; palette?: string };

export function legacyPack(p: LegacyPack): Pick<PackSummary, 'id' | 'slug' | 'name' | 'tier' | 'palette' | 'topItems'> {
  return { ...p, palette: p.palette ?? (p.audience === 'her' ? 'rose' : 'standard'), topItems: p.topItems.map(legacyItem) };
}
