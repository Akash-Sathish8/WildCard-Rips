"""Retail prices (shown in the app) and our buy cost (server only), kept in one CSV the team edits.

    python3 tools/catalog/prices.py export   # refresh docs/catalog-prices.csv from the catalog, keeping filled-in cells
    python3 tools/catalog/prices.py apply    # copy retail_cents into docs/fragrance-catalog.json, re-solve mock weights

Columns: key, brand, name, conc, ml, retail_cents, cost_cents, cost_source.
- retail_cents: the brand's list price (MSRP) in cents. What the app shows and what sell-back pays from.
  Blank = the app keeps showing the old value (FragranceNet's price) for that bottle.
- cost_cents: what we pay for one bottle. Prefilled from the FragranceNet price already in the catalog
  (harvested 2026-11-09). Never copied into the catalog JSON or any API response; only the API seed reads it.
- cost_source: where cost_cents came from (free text).
"""
import csv, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CATALOG = os.path.join(ROOT, "docs", "fragrance-catalog.json")
PRICES = os.path.join(ROOT, "docs", "catalog-prices.csv")
COLUMNS = ["key", "brand", "name", "conc", "ml", "retail_cents", "cost_cents", "cost_source"]
FRAGRANCENET = "FragranceNet price, 2026-11-09"

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build import solve  # noqa: E402


def guide_cents(item):
    return item.get("guideCents") or item["guide"] * 100


def shown_cents(item):
    return item.get("retailCents") or guide_cents(item)


def read_prices():
    if not os.path.exists(PRICES):
        return {}
    with open(PRICES, newline="") as f:
        return {row["key"]: row for row in csv.DictReader(f)}


def cents(cell, key, column):
    cell = (cell or "").strip().replace(",", "")
    if not cell:
        return None
    if not cell.isdigit() or int(cell) <= 0:
        sys.exit(f"{key}: {column} must be whole cents, e.g. 12500 for $125.00 (got {cell!r})")
    return int(cell)


def export():
    catalog = json.load(open(CATALOG))
    saved = read_prices()
    items = {}
    for pool in catalog["pools"].values():
        for i in pool:
            items.setdefault(i["key"], i)
    rows = []
    for key, i in sorted(items.items(), key=lambda kv: (kv[1]["brand"].lower(), kv[1]["name"].lower(), kv[1]["ml"])):
        old = saved.get(key, {})
        cost, source = old.get("cost_cents", ""), old.get("cost_source", "")
        if not cost and i.get("source") == "fragrancenet":
            cost, source = str(i["guideCents"]), FRAGRANCENET
        rows.append({
            "key": key, "brand": i["brand"], "name": i["name"], "conc": i["conc"], "ml": i["ml"],
            "retail_cents": old.get("retail_cents") or (str(i["retailCents"]) if i.get("retailCents") else ""),
            "cost_cents": cost, "cost_source": source,
        })
    with open(PRICES, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        w.writeheader()
        w.writerows(rows)
    print(f"{len(rows)} bottles -> {os.path.relpath(PRICES, ROOT)} "
          f"({sum(1 for r in rows if r['retail_cents'])} with retail, {sum(1 for r in rows if r['cost_cents'])} with cost)")


def apply():
    catalog = json.load(open(CATALOG))
    prices = read_prices()
    filled = 0
    for pool in catalog["pools"].values():
        for i in pool:
            retail = cents(prices.get(i["key"], {}).get("retail_cents"), i["key"], "retail_cents")
            if retail:
                i["retailCents"] = retail
                filled += 1
            else:
                i.pop("retailCents", None)
    # Keep every pack on its payout target (90% unless the pack says) on the value the app shows.
    for pack in catalog["packs"]:
        pool = catalog["pools"][pack["pool"]]
        weights, ev = solve([shown_cents(i) for i in pool], pack["price"] * 100, pack.get("ev", 90) / 100, pack.get("classicShape") == "centered")
        for i, w in zip(pool, weights):
            i["mockWeight"] = w
        pool.sort(key=lambda i: -shown_cents(i))
        print(f"{pack['audience']:<4} {pack['name']:<6} ${pack['price']:>4}  EV {ev * 100:.2f}%")
    json.dump(catalog, open(CATALOG, "w"), indent=1, ensure_ascii=False)
    print(f"retail set on {filled} pool entries")


if __name__ == "__main__":
    {"export": export, "apply": apply}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: sys.exit(__doc__))()
