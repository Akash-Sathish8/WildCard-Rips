# Image credits

Product images in the app must come from a source that grants us the right to use them.
Every image ships with its attribution in `ItemCard.imageCredit` when its license requires one,
and the app shows that credit on the item sheet.

Cutouts are made with `tools/cutout/cutout.swift` (Apple Vision subject masking). A cutout of a
CC BY-SA photo is an adaptation and is shared under the same license.

| File | Item | Source | Author | License |
| --- | --- | --- | --- | --- |
| apps/ios/Rip/Resources/Bottles/versace-eros-edt.png | Versace Eros EDT | https://commons.wikimedia.org/wiki/File:VersaceEros121.jpg | Benny191 | CC BY-SA 4.0 |
| apps/ios/Rip/Resources/Bottles/jpg-le-male-edt.png | Jean Paul Gaultier Le Male EDT | https://commons.wikimedia.org/wiki/File:Gaultier_Le_M%C3%A2le.jpg | Bruce The Deus | CC BY-SA 3.0 |

These two are development fixtures from the only freely licensed photos that match the catalog.

## Dev placeholders (unlicensed)

Every other catalog SKU currently shows a brand or retailer packshot pulled from the web
(sources in `docs/dev-image-sources.json`, fetched and cut out with `tools/dev-images`). They
live in `apps/ios/Rip/Resources/BottlesDev/`, which is gitignored and excluded from Release
builds, and the app labels them "Placeholder image, not licensed" on the item sheet. They must
be replaced with licensed or our own photos before any launch (see docs/image-permissions.md).

Harvested catalog items (`"source": "fragrancenet"` in the catalog) use FragranceNet's bottle-only
image for their size variant (`tools/dev-images/fragrancenet.py`, keyed by `sku`), under the same
dev-placeholder rules. The CDN's "photo coming soon" graphic is detected and dropped; a size with no
photo borrows a sibling size's photo of the same line, or falls back to the drawn bottle.

