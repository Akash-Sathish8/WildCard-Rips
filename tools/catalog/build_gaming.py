"""Build packages/categories/gaming/data/catalog.json from docs/designs/gaming-prices.csv.

    python3 tools/catalog/build_gaming.py

Only rows with in_catalog=yes go in. A row's `pools` lists the packs it sits in ("g10|g25");
chase=yes marks a console, which shares the pack's fixed chase odds. Value is the regular price,
cost the modeled purchase price (docs/designs/gaming-research.md).
"""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PACKS = [
    # Payout targets leave at least 4% margin in every mode both when everything is sold back at 100%
    # and when everything ships (docs/designs/gaming-sim). $25 is lower because its items ship at a loss more often.
    {"slug": "gaming-10", "name": "Gaming 10", "tier": "starter", "price": 10, "pool": "g10", "ev": 87.0, "classicShape": "centered", "chaseOneIn": {"steady": 1000, "classic": 500, "wild": 250}},
    {"slug": "gaming-25", "name": "Gaming 25", "tier": "core", "price": 25, "pool": "g25", "ev": 86.7, "classicShape": "centered", "chaseOneIn": {"steady": 1000, "classic": 500, "wild": 250}},
    {"slug": "gaming-75", "name": "Gaming 75", "tier": "elite", "price": 75, "pool": "g75", "ev": 90.2, "classicShape": "centered", "chaseOneIn": {"steady": 1000, "classic": 500, "wild": 250}},
]


def cents(s: str) -> int:
    return round(float(s) * 100)


def main() -> None:
    rows = [r for r in csv.DictReader(open(ROOT / "docs/designs/gaming-prices.csv", newline="")) if r["in_catalog"] == "yes"]
    products, pools = {}, {p["pool"]: [] for p in PACKS}
    for r in rows:
        key = r["key"]
        if key in products:
            raise SystemExit(f"duplicate key {key}")
        products[key] = {
            "brand": r["brand"],
            "product": r["name"],
            "type": r["type"],
            "platform": r["platform"] or None,
            "retailer": r["retailer_id"],
            "retailerSku": r["identifier"],
            "valueCents": cents(r["regular_price_usd"]),
            "costCents": cents(r["modeled_cost_usd"]),
            "units": 1,
            "chase": r["chase"] == "yes",
        }
        for pool in filter(None, r["pools"].split("|")):
            pools[pool].append(key)
    for pool in pools.values():
        pool.sort(key=lambda k: (-products[k]["valueCents"], k))
    out = {"version": 1, "packs": PACKS, "products": dict(sorted(products.items())), "pools": pools}
    (ROOT / "packages/categories/gaming/data/catalog.json").write_text(json.dumps(out, indent=1) + "\n")
    print({p: len(k) for p, k in pools.items()}, len(products), "products")


if __name__ == "__main__":
    main()
