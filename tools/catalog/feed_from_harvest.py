#!/usr/bin/env python3
"""
Build a price feed CSV (the format `ops reprice --feed` reads) from the FragranceNet harvest of
2026-11-09 (tools/catalog/data/harvest.json, gitignored).

  python3 tools/catalog/feed_from_harvest.py > /tmp/fn-2026-11-09.csv

Matching:
  - catalog products harvested from FragranceNet carry its size SKU (`sku`): matched by SKU;
  - the hand-entered products (no `sku`): matched by brand, line, concentration and size, only
    when exactly one FragranceNet size fits;
  - vintage batches (`year`) and anything not sealed (testers, unboxed) are never matched: a
    sealed retail price would overvalue them. They stay out of the packs until priced by hand
    (`ops price:override`).

retail_cents is FragranceNet's selling price (`ourPrice`). cost_cents is left empty: a
retailer's price isn't our cost. Prints a summary to stderr.
"""
import csv
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AS_OF = "2026-11-09"


def norm(s):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower())


def main():
    harvest = json.loads((ROOT / "tools/catalog/data/harvest.json").read_text())
    catalog = json.loads((ROOT / "docs/fragrance-catalog.json").read_text())

    by_sku, by_attrs = {}, {}
    for designer, line, conc, *_rest, sizes in harvest:
        b, l = norm(designer), norm(line)
        if l.startswith(b) and l != b:
            l = l[len(b):]
        for sku, ml, price in sizes:
            by_sku[str(sku)] = price
            by_attrs.setdefault((b, l, conc, ml), set()).add(price)

    products = {}
    for items in catalog["pools"].values():
        for i in items:
            products[i["key"]] = i

    rows, skipped = [], {"vintage or not sealed": [], "no FragranceNet price": []}
    for key, i in sorted(products.items()):
        if i.get("year") or i["condition"] != "sealed":
            skipped["vintage or not sealed"].append(key)
            continue
        price = None
        if i.get("sku"):
            price = by_sku.get(str(i["sku"]))
        else:
            fits = by_attrs.get((norm(i["brand"]), norm(i["name"]), i["conc"], i["ml"]), set())
            if len(fits) == 1:
                price = next(iter(fits))
        if price is None:
            skipped["no FragranceNet price"].append(key)
            continue
        rows.append((key, round(price * 100)))

    w = csv.writer(sys.stdout, lineterminator="\n")
    w.writerow(["product_key", "retail_cents", "cost_cents", "in_stock", "source", "as_of"])
    for key, cents in rows:
        w.writerow([key, cents, "", "", "fragrancenet", AS_OF])
    print(f"{len(rows)} of {len(products)} products priced.", file=sys.stderr)
    for why, keys in skipped.items():
        print(f"{len(keys)} {why}: {', '.join(keys)}", file=sys.stderr)


if __name__ == "__main__":
    main()
