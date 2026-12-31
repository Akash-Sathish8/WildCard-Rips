# Image credits

Product images in the app must come from a source that grants us the right to use them.
Every image ships with its attribution in `ItemCard.imageCredit` when its license requires one,
and the app shows that credit on the item sheet.

Cutouts are made with `tools/cutout/cutout.swift` (Apple Vision subject masking). A cutout of a
CC BY-SA photo is an adaptation and is shared under the same license.

The iPhone app ships no product photos: every item is its 3D model's still, from the site, or the
gift box (`apps/ios/Rip/Features/Rip/Art/ItemStills.swift`).

## Dev placeholders

The web's model tools read shop photos fetched and cut out with `tools/dev-images`. They live in
`apps/ios/Rip/Resources/BottlesDev/`, which is gitignored and in no build of the app.

Harvested catalog items (`"source": "fragrancenet"` in the catalog) use the bottle-only image for
their size variant (`tools/dev-images/fragrancenet.py`, keyed by `sku`). The "photo coming soon"
graphic is detected and dropped. If the bottle image is missing, the script tries
the main product photo for the same SKU.
