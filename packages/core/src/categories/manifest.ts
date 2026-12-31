import type { CategoryManifest, CategoryPlugin, ItemArtKind, ItemDisplay, ItemPresentation } from './plugin';

export const ITEM_ART_KINDS: readonly ItemArtKind[] = ['object', 'bottle', 'watch', 'bag', 'lipstick', 'compact', 'sneaker', 'ring'];
export const SHELF_ID_RE = /^[a-z][a-z0-9_-]{0,31}$/;
/** The tallest an item stands on the collection shelves (the apps' shelf layout is sized for it). */
export const MAX_ITEM_SCALE = 1.1;
/** How narrow (a lipstick) and how wide (a palette, a tote) an item's frame may be. */
export const MIN_ITEM_ASPECT = 0.2;
export const MAX_ITEM_ASPECT = 3;

/** The plugin's manifest with defaults filled in: "item"/"items", one shelf, photo art. */
export function categoryManifest(plugin: Pick<CategoryPlugin, 'id' | 'displayName' | 'manifest' | 'rippable'>): CategoryManifest {
  const m = plugin.manifest ?? {};
  return {
    id: plugin.id,
    displayName: m.displayName ?? plugin.displayName,
    noun: m.noun ?? { one: 'item', many: 'items' },
    shelves: m.shelves ?? [],
    art: m.art ?? 'object',
    chaseNoun: m.chaseNoun ?? { one: 'chase item', many: 'chase items' },
    rippable: plugin.rippable !== false,
  };
}

/** Problems with a plugin's manifest (empty when fine). Used by assertValidPlugin. */
export function manifestProblems(plugin: Pick<CategoryPlugin, 'id' | 'displayName' | 'manifest'>): string[] {
  const problems: string[] = [];
  const m = categoryManifest(plugin);
  if (!m.noun.one.trim() || !m.noun.many.trim()) problems.push('manifest.noun needs both one and many');
  if (!m.chaseNoun.one.trim() || !m.chaseNoun.many.trim()) problems.push('manifest.chaseNoun needs both one and many');
  if (!ITEM_ART_KINDS.includes(m.art)) problems.push(`manifest.art must be one of ${ITEM_ART_KINDS.join(', ')}`);
  const seen = new Set<string>();
  for (const s of m.shelves) {
    if (!SHELF_ID_RE.test(s.id)) problems.push(`manifest.shelves: bad id "${s.id}" (must match ${SHELF_ID_RE})`);
    if (seen.has(s.id)) problems.push(`manifest.shelves: "${s.id}" is listed twice`);
    if (!s.label?.trim()) problems.push(`manifest.shelves: "${s.id}" needs a label`);
    seen.add(s.id);
  }
  return problems;
}

/** The shelf a pack sits on when none is given: the category's first, or '' for a one-shelf category. */
export function defaultShelf(manifest: CategoryManifest): string {
  return manifest.shelves[0]?.id ?? '';
}

/**
 * Whether a name already says this, as whole words: "Gel Eyeliner Pencil" says "Eyeliner". For what kind of
 * thing it is, never for a shade or a size: "Black Opium" doesn't say the shade is Black.
 */
export function nameSays(name: string, kind: string): boolean {
  const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  return words(name).includes(words(kind));
}

/** Full display fields for an item card, from what the plugin gave plus defaults. */
export function itemDisplay(
  title: string,
  presentation: Pick<ItemPresentation, 'subtitle' | 'display' | 'badges'>,
  art: ItemArtKind,
): ItemDisplay {
  const d = presentation.display ?? {};
  const scale = typeof d.scale === 'number' && Number.isFinite(d.scale) ? Math.min(MAX_ITEM_SCALE, Math.max(0.1, d.scale)) : 0.85;
  const name = d.name ?? title;
  // Keep a leading brand ("Apple Watch") on the name line.
  const embedded = !d.label && d.brand && `${name.toLowerCase()} `.startsWith(`${d.brand.toLowerCase()} `);
  const brand = embedded ? null : d.brand ?? null;
  const label = d.label ?? (brand ? `${brand} ${name}` : name);
  // null means "no detail line"; only a missing detail falls back to the subtitle.
  const detail = d.detail !== undefined ? d.detail : presentation.subtitle || null;
  return {
    brand,
    name,
    label,
    fullLabel: [label, detail, ...presentation.badges.filter((b) => !nameSays(label, b))].filter(Boolean).join(' · '),
    detail,
    highlight: d.highlight ?? null,
    scale,
    heightCm: d.heightCm ?? null,
    aspect: typeof d.aspect === 'number' && Number.isFinite(d.aspect) && d.aspect > 0 ? Math.min(MAX_ITEM_ASPECT, Math.max(MIN_ITEM_ASPECT, d.aspect)) : null,
    art: { kind: d.art?.kind ?? art, hints: d.art?.hints ?? {} },
  };
}
