# Category plug-ins

Every product vertical (fragrances, gold jewelry, watches, ...) is a plug-in that
implements `CategoryPlugin` from `@rip/core`. The core never imports a category;
apps register plug-ins in a `CategoryRegistry` at startup. `fragrances/` is the
worked example.

**Rule:** adding a category must not require any change in `packages/core`. If it
does, the interface is wrong. Fix the interface first, in its own change.

## Adding a category

1. Copy `_template/` to a new folder, e.g. `gold/`. Rename the package to
   `@rip/category-gold` in `package.json`.
2. Set `id` (a stable slug; it is stored on every item and pack) and `displayName`.
3. Define `itemSchema` with zod: exactly the fields intake needs for one item.
   Money fields are integer-cent strings; weights and contents are integers in
   small units (for example millionths of a troy ounce). No floats.
4. Implement `authenticate()` against a verifier interface you inject (assay lab,
   hallmark registry, batch-code lookup). Return `ok: false` with reasons for a
   failed check; throw only for infrastructure errors.
5. Implement `priceOracle()` (and `valueFloor()` if the item has a hard floor such
   as melt value). The core re-applies the floor to every quote. Leave it out when
   there is no floor (fragrances have none); the core then stores none.
6. Set `buybackPolicy`, `shippingRules` (hazmat, signature threshold, blocked
   ship regions as ISO 3166-1/2 codes such as `US-AK`) and `restrictedRegions`
   (where it may not be sold at all).
7. Optionally implement `presentItem()` so the app can render item cards.
8. Make the contract suite pass: `runCategoryPluginContract(() => createX(), fixtures)`
   from `@rip/core/testing`, plus category-specific tests.
9. Register it in `apps/api/src/registry.ts`. Per-region availability is the
   `category:<id>` feature flag; no deploy needed to switch it off somewhere.
