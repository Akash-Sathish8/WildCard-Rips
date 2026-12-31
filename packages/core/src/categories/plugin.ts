import type { z } from 'zod';
import type { Cents } from '../money';

/**
 * The contract every product category implements. The core only ever talks to
 * categories through this interface (via the CategoryRegistry). Adding a
 * category must never require a change in @rip/core.
 */
export interface CategoryPlugin<TAttrs = unknown> {
  /** Stable slug: "fragrances", "gold", "watches". */
  id: string;
  displayName: string;

  /** Category-specific item fields (grader, cert number, metal, weight, ...). */
  itemSchema: z.ZodType<TAttrs>;

  /** Verify an item at intake (cert lookup, assay, batch code, ...). Never throws for a failed check. */
  authenticate(item: ItemDraft<TAttrs>): Promise<AuthResult>;

  /** Current fair market value. Must already respect the category's own floor. */
  priceOracle(item: Item<TAttrs>): Promise<PriceQuote>;

  /** Optional hard floor (e.g. melt value). The core re-applies it to every quote. */
  valueFloor?(item: Item<TAttrs>): Promise<Cents>;

  /** Buyback decay schedule. */
  buybackPolicy: BuybackPolicy;

  /** Hazmat and shipping-region rules. */
  shippingRules: ShippingRules;

  /** Regions where this category may not be sold at all, on top of global geofencing. */
  restrictedRegions?: string[];

  /**
   * Whether packs in this category can be opened (bought and ripped). Default true. False: the
   * packs are on the shelves with their odds, but buying is refused ("Not available yet") and
   * the apps show that instead of the rip button. Selling back and shipping are unaffected.
   */
  rippable?: boolean;

  /**
   * Whether the category is on when no `category:<id>` flag row says otherwise. Default true.
   * False: hidden from players (no shelves, packs or purchases) until a flag row turns it on;
   * admins and per-user flag rows still see it (a demo account only by such a row).
   */
  defaultEnabled?: boolean;

  /**
   * Prices that move every day on their own (bullion follows spot). The daily reprice asks
   * `priceOracle` again for every unit in stock or in someone's collection before it re-solves the
   * odds, instead of waiting for a price feed.
   */
  livePrices?: boolean;

  /**
   * Only what its store has: an item is in the packs only while a reading of the last STOCK_PROOF_MS says it is in
   * stock. Without one it leaves and comes back with the next; meanwhile its packs can't be bought.
   * Default false: a sold-out item stays winnable, and a win is bought from another site.
   */
  soldOutLeaves?: boolean;

  /** Optional presentation hints so generic UIs can render an item card. */
  presentItem?(attrs: TAttrs): ItemPresentation;

  /**
   * How the apps show this category: what an item is called, the shelves on the Packs screen
   * and how an item is drawn. Optional; `categoryManifest()` fills the gaps with defaults that
   * work for any product (items, one shelf, photo art).
   */
  manifest?: Partial<Omit<CategoryManifest, 'rippable'>>;
}

/**
 * Everything an app needs to show a category without category-specific code. Served to the
 * apps with the pack list (`GET /packs` -> `categories`), so a new category needs no app release.
 */
export interface CategoryManifest {
  id: string;
  displayName: string;
  /** What one item is called in app copy: { one: 'bottle', many: 'bottles' }. Lower case. */
  noun: { one: string; many: string };
  /**
   * Tabs on the Packs screen (Colognes / Perfumes). Every pack sits on one shelf (`packs.shelf`).
   * Empty: the category is one shelf, labelled with its displayName.
   */
  shelves: CategoryShelf[];
  /**
   * How apps draw an item. Its photo always wins; this is what's drawn while it loads or when
   * there is none, and which effects apply:
   *   'bottle'   the drawn bottle, plus glass and liquid on the photo (fragrance)
   *   'watch' | 'bag' | 'lipstick' | 'compact' | 'sneaker' | 'ring'   a procedural drawing of
   *              that product, steered by the item's art hints (seed, tint, accent, variant)
   *   'object'   (the default) a neutral block with the brand's initial; works for anything
   * Apps that don't know a kind fall back to 'object'.
   */
  art: ItemArtKind;
  /**
   * What the pack's fixed-odds chase items are called next to their published odds:
   * { one: 'console', many: 'consoles' } reads "Any console: 1 in 500". Lower case.
   */
  chaseNoun: { one: string; many: string };
  /**
   * From `CategoryPlugin.rippable`: false shows "Not available yet" in place of the rip button.
   * Older apps don't read it; the server refuses the purchase with the same message.
   */
  rippable: boolean;
}

export type ItemArtKind = 'object' | 'bottle' | 'watch' | 'bag' | 'lipstick' | 'compact' | 'sneaker' | 'ring';

export interface CategoryShelf {
  /** Stable slug stored on packs, e.g. "him". */
  id: string;
  /** Tab label, e.g. "Colognes". */
  label: string;
  /** Pack box colours. 'standard' unless set; apps fall back to it for names they don't know. */
  palette?: 'standard' | 'rose';
}

export interface ItemDraft<TAttrs = unknown> {
  categoryId: string;
  title: string;
  attributes: TAttrs;
}

export interface Item<TAttrs = unknown> extends ItemDraft<TAttrs> {
  id: string;
  costBasisCents: Cents;
}

export interface AuthResult {
  ok: boolean;
  /** e.g. "pcgs_cert_lookup", "assay", "batch_code". */
  method: string;
  /** External reference, e.g. a cert number or lab report id. */
  reference?: string;
  /** Why the check failed (or warnings on success). */
  reasons: string[];
  /** Raw details from the verifier, stored for audit. */
  details: Record<string, unknown>;
  checkedAt: Date;
}

export interface PriceQuote {
  cents: Cents;
  /** e.g. "pcgs_price_guide", "melt". */
  source: string;
  asOf: Date;
  floorCents?: Cents;
  /** Breakdown for audit/UI, e.g. { guide: "125000", melt: "98000" }. Money as integer strings. */
  components?: Record<string, string>;
}

/**
 * Ordered decay steps. A step applies while elapsed time since reveal is
 * strictly less than `untilSeconds`. The final step has `untilSeconds: null`
 * and applies forever after.
 */
export interface BuybackPolicy {
  steps: BuybackStep[];
}

export interface BuybackStep {
  untilSeconds: number | null;
  /** Offer as basis points of the FMV snapshot (10000 = 100%). */
  bps: number;
}

export interface ShippingRules {
  hazmat: boolean;
  /** Regions this category cannot be shipped to (ISO 3166-1/2 codes). */
  blockedShipRegions: string[];
  /** What the user is told when their address is in a blocked region. A generic line if unset. */
  blockedRegionMessage?: string;
}

export interface ItemPresentation {
  subtitle: string;
  badges: string[];
  /** Label/value pairs for a detail view. */
  facts: Array<{ label: string; value: string }>;
  /** Structured fields apps lay out directly (no parsing of `facts`). Missing parts get defaults. */
  display?: Partial<ItemDisplay>;
}

/**
 * How an item card is laid out, the same for every category: a small `brand` line, a big
 * `name`, a `detail` line, and hints for the art. Sent on every item card as `display`.
 */
export interface ItemDisplay {
  /** Small line above the name ("Creed", "Rolex"). */
  brand: string | null;
  /** The big line ("Aventus", "Submariner"). Defaults to the item's title. */
  name: string;
  /**
   * Brand and name on one line ("Creed Aventus"), for rows and sentences. A category gives its own
   * when the two don't simply join ("Hugo Boss" + "Boss Bottled" is "Hugo Boss Bottled").
   * Defaults to the brand and the name, or the name alone.
   */
  label: string;
  /** The name and variant together for previews and receipts. */
  fullLabel: string;
  /** One line under the name ("EDP · 100 ml", "41 mm · Steel"). Defaults to the subtitle. */
  detail: string | null;
  /** The one badge worth putting on the art ("Tester", "2010 batch"), if any. */
  highlight: string | null;
  /** How tall the item stands next to others of its category (collection shelves): 1 = full size, 0.1…1.1. Default 0.85. */
  scale: number;
  /** Real height in centimetres (AR, true-size views), if known. */
  heightCm: number | null;
  /**
   * Width / height of the item as drawn (its photo cutout, else its kind's usual shape): frames
   * that hold it (reveal, shelves, slots) size to this. 0.2…3; null = the apps' bottle default.
   */
  aspect: number | null;
  /** Art kind and its hints. Hints are opaque to the core; each art kind documents its own. */
  art: { kind: ItemArtKind; hints: Record<string, string | number | boolean> };
}
