"""Build packages/categories/gaming/data/catalog.json from docs/designs/gaming-prices.csv.

    python3 tools/catalog/build_gaming.py

Only rows with in_catalog=yes go in. A row's `pools` lists the packs it sits in ("g10|g25");
chase=yes marks a console, which shares the pack's fixed chase odds. Value is the regular price rounded
up to the whole dollar, as the daily price job does (ceilToDollar); cost is the modeled purchase price
(docs/designs/gaming-research.md). The build stops on any row that breaks the evidence rules.
"""
import csv
import json
import math
import re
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


def dollars_up(s: str) -> int:
    return math.ceil(cents(s) / 100) * 100


STOP = {"the", "a", "an", "of", "and", "edition", "nintendo", "switch", "2", "playstation", "5", "ps5", "xbox", "series", "x", "s", "one", "for", "standard", "game"}


def same_product(name: str) -> str:
    """Title without marks, punctuation and platform words: two rows with this and the platform equal are one product."""
    return " ".join(t for t in re.findall(r"[a-z0-9]+", re.sub("[\u2122\u00ae\u00a9]", "", name).lower().replace("&", " and ")) if t not in STOP)


def broken(r: dict) -> list[str]:
    """Every reason a catalog row may not be sold. The CSV is the evidence, so each rule reads it."""
    out = []
    if r.get("on_sale") == "yes":
        out.append("on sale: the owner has not agreed to sale items")
    if r["condition"] != "New":
        out.append(f"condition {r['condition']!r}, not New")
    if not r["regular_price_usd"]:
        out.append("no regular price")
    if not r["current_price_usd"]:
        out.append("no current price")
    elif r["regular_price_usd"] and cents(r["current_price_usd"]) > cents(r["regular_price_usd"]):
        out.append("current price above regular price")
    elif r["regular_price_usd"] and cents(r["current_price_usd"]) < cents(r["regular_price_usd"]) and r.get("on_sale") != "yes":
        out.append("selling below its regular price but not marked on_sale")
    if not re.match(r"^(InStock|In stock|LimitedAvailability)", r["stock"]):
        out.append(f"stock {r['stock']!r}")
    if not r["identifier"]:
        out.append("no identifier")
    if not r["pools"]:
        out.append("in no pack")
    if r["type"] in ("Game", "Console") and not r["platform"]:
        out.append("no platform")
    needs_second = r["chase"] == "yes" or (r["regular_price_usd"] and cents(r["regular_price_usd"]) > 10000)
    if needs_second and not (r["second_source_url"] and r["second_source_price_usd"] and re.match(r"^(InStock|In stock)", r["second_source_stock"])):
        out.append("over $100 or a console without an in-stock second source")
    return out


def main() -> None:
    rows = [r for r in csv.DictReader(open(ROOT / "docs/designs/gaming-prices.csv", newline="")) if r["in_catalog"] == "yes"]
    problems, seen = [], {}
    for r in rows:
        problems += [f"{r['key']}: {p}" for p in broken(r)]
        same = (same_product(r["name"]), r["platform"])
        if same in seen:
            problems.append(f"{r['key']}: same product as {seen[same]} ({r['name']}, {r['platform']})")
        seen[same] = r["key"]
    if problems:
        raise SystemExit("gaming-prices.csv breaks the catalog rules:\n" + "\n".join(problems))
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
            "valueCents": dollars_up(min((r["regular_price_usd"], r["current_price_usd"]), key=cents)),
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
