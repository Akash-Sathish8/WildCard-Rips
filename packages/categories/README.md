# Category plug-ins

Every product vertical (fragrances, watches, bags, makeup, ...) is a plug-in that implements
`CategoryPlugin` from `@rip/core`. Nothing else knows about a category: the core, the seed, the ops
tools, the web app and the iOS app all read it through the registry and the manifests the API
serves. `fragrances/` is the worked example; `_template/` is what new ones start from.

**Rule:** adding a category must not require a change anywhere except its own folder and one
entry in `apps/api/src/registry.ts`. If it does, the interface is wrong: fix the interface first,
in its own change.

## Adding a category (about 15 minutes to a first pack)

```sh
pnpm new:category watches "Watches" watch watches   # id, display name, noun, plural noun
```

That copies `_template/` to `packages/categories/watches`, renames everything, adds it to
`INSTALLED_CATEGORIES` in `apps/api/src/registry.ts` and the API's dependencies, and runs
`pnpm install`. Then, in the new `src/index.ts`:

1. **Fields** (`itemSchema`, zod): exactly what intake captures for one unit. Money is integer-cent
   strings; weights and sizes are integers in small units. No floats.
2. **Manifest** (how the apps show it; all optional):
   - `noun`: what one item is called in copy ("watch" / "watches").
   - `shelves`: tabs on the Packs screen, e.g. `[{ id: 'him', label: 'Colognes' }, { id: 'her', label: 'Perfumes', palette: 'rose' }]`.
     Leave empty for one tab named after the category.
   - `art`: what's drawn until an item has a photo: `watch`, `bag`, `lipstick`, `compact`, `sneaker`,
     `ring`, `bottle` (adds glass and liquid; fragrance) or `object` (a neutral block).
3. **Display** (`presentItem().display`): `brand`, `name`, `detail` (the line under the name), `highlight`
   (the one badge on the art), `scale` (shelf height, 1 = full size), `heightCm` (AR), and art hints:
   `{ kind: 'watch', hints: { tint: 'navy', accent: 'gold', variant: 'square' } }`. See
   `docs/api-contract.md` (ItemDisplay) for every hint.
4. **Authenticate** against a verifier interface you inject (serial lookup, lab report). Return
   `ok: false` with reasons for a failed check; throw only for infrastructure errors.
5. **Price**: `priceOracle()`, plus `valueFloor()` if the item has a hard floor such as melt value.
6. **Rules**: `buybackPolicy`, `shippingRules` (hazmat, `blockedShipRegions`
   as ISO 3166-1/2 codes, and `blockedRegionMessage`, e.g. "Nail polish ships by ground only"),
   and `restrictedRegions` (where it may not be sold at all).
7. **Catalog**: the starting stock in `data/catalog.json` (packs, each naming a pool and a shelf;
   pools of products with a value and a unit count), mapped to the generic `CategoryCatalog` by
   `parse<Name>Catalog()`. Keep the file in whatever shape is easiest to maintain.
8. `pnpm --filter @rip/category-watches test`: the contract suite (`runCategoryPluginContract`)
   checks the schema, auth, price, buyback, shipping, manifest, display and that every catalog
   unit passes intake.
9. `pnpm db:seed`: stocks only packs that don't exist yet (it skips existing slugs), solving each
   pack's odds to 90% EV.

Photos: add entries keyed by product key to `docs/bottle-images.json`. Until a product has one, the
apps draw it by its art kind. The apps need no release: they read the new category, its shelves,
noun and art from `GET /packs`. A new category is live as soon as it's installed; set
`rippable: false` on the plug-in to show its packs without selling them yet ("Not available yet").

`defaultEnabled: false` on the plug-in keeps the whole category hidden (no shelves, packs or
purchases, not even by a direct link) until a `category:<id>` flag row turns it on; admins and
per-user flag rows still see it, a demo account only by such a row. `ops catalog:stock` leaves it
out unless named (`--category <id>`), and `catalog:restock` unless its pack is (`--packs <slug>`). Without it a new category is on as soon as it is deployed. A category
that must not open yet sets both.

Fixed chase odds: a catalog pack may set `chaseOneIn: { new: { steady, classic, wild }, retro: { … } }`
(a published "1 in N" for any product of each group, one group or both) and mark products
`chase: 'new'` or `chase: 'retro'`. Each group's products share its chance equally; the rest of the
pool is solved to the pack's payout target as usual (`packages/core/src/packs/chase.ts`). If a chase
product is repriced or removed its group's chance stays the same; with a published group empty the
price job pauses the pack (`rebalance:chase_unavailable`), whichever level publishes it. Bad odds or
an empty group stop the catalog tools before anything is booked, in a dry run too. A pack whose
stored weights don't give exactly its published chances can't be bought or activated: the change that
did it pauses the pack (`ev_guard:chase_odds`) until the odds are re-solved. `offerWild: false` leaves a pack without
Wild (its Wild weights stay null).
Switch it off per region without a deploy with the `category:<id>` feature flag. In production,
stock its packs with `ops catalog:stock --images https://img.ripwildcard.com/bottles` (it runs in
the API, through OPS_URL).

## What the apps rely on

- `GET /categories` and `GET /packs` -> `categories`: the manifests (noun, shelves, art).
- Every item card's `display`: layout and art. Apps never parse `facts` (those are for the item sheet).
- Every pack's `shelf`, `shelfLabel` and `palette`.

An app build that doesn't know an art kind draws it as `object`; an unknown palette draws as
`standard`. So a category that needs a new kind of drawing still works in old builds.
