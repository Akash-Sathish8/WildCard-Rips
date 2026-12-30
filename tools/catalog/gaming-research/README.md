# Gaming price research scripts

These read product pages in a real Chrome over CDP (`http://localhost:29229`) as a signed-out
visitor. They don't log in or get around blocks, CAPTCHAs or rate limits. Output goes to
`$RESEARCH_DIR` (default `research-out/`, not committed). The first-pass Nintendo CSV is read from `$SEED_DIR` (default `$RESEARCH_DIR/seed`). `models.py` writes `docs/designs/gaming-models.csv` from catalog rows and `dims.jsonl` (page text only, no images); dimensions not stated on the page stay blank.

| Script | Reads | Writes |
|---|---|---|
| `gs3.mjs urls.txt out.jsonl` | GameStop pages: the selected condition card, each card's price and class, the New card's buyability, the delivery text and Add to Cart | one JSON line per page |
| `gen2.mjs urls.txt out.jsonl` | Other stores: the JSON-LD offer, visible was or strike-through prices, "% off" and "save $" text, stock text | one JSON line per page |
| `gen3.mjs urls.txt out.jsonl` | Same as `gen2.mjs`, one page at a time at least 12 s apart (`DELAY`); stops for good on a 403, 429 or challenge page | one JSON line per page, plus a screenshot of the product photo for the look check |
| `dims.mjs urls.txt out.jsonl` | Description, size and dimension lines, and color words, for `gaming-models.csv` | one JSON line per page |
| `links.mjs pattern url...` | Product links on listing pages | URLs to stdout |
| `terms.mjs url...` | Terms pages | text into `$RESEARCH_DIR/terms/` |
| `curate.py` | All of the above plus `prices-v1.csv`, which is the previous `gaming-prices.csv` and supplies the stable keys | `docs/designs/gaming-prices.csv` and `gaming-recheck.csv` |
| `models.py` | `gaming-prices.csv` and `dims.jsonl` | `docs/designs/gaming-models.csv` |

Then run `python3 tools/catalog/build_gaming.py`. It refuses any row that breaks a rule.

## Own price and own stock (`page_rules.py`, test `page_rules_test.py`)

- A crossed-out price is never the selling price. On BigCommerce (Stone Age Gamer) "$5.99 $4.49 (You save $1.50)" by the product's title means on sale: the selling price is the last price before "(You save", and the row stays out of the packs.
- Stock text further down a page ("in stock", "Add to Cart") belongs to related products. On BigCommerce only the page's own `"instock": true|false` flag counts, and `"purchasable": false` also means no; with no flag the row is not in stock, and `gaming-packs.ts` leaves out any Stone Age Gamer row whose stock isn't `InStock` from that flag.
- Stone Age Gamer pre-orders: "Expected release date is <date>" means not in stock, although its own flag says "instock": true.
- PowerA: "item(s) are backordered. Expected in stock <date>" means not in stock, whatever its JSON-LD says.

## GameStop rule

A GameStop row counts only if all of these hold:

- The New card is the selected condition.
- The New card has its own price.
- The New card can be bought.
- The page offers Ship to Home, not in-store only.
- Add to Cart is present.
- The New price is not below the Pre-Owned price, since that is clearance, not a regular price.

The first extractor read the first price and any Add to Cart on the page. When New was unavailable, both of those came from the Pre-Owned card.
