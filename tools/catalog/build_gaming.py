"""Check docs/designs/gaming-prices.csv against the catalog evidence rules.

    python3 tools/catalog/build_gaming.py

Every row with in_catalog=yes must pass (New, in stock, regular and current price, not on sale,
an identifier, a platform for games and consoles, a second source over $100, no duplicate
product). The catalog itself (packages/categories/gaming/data/catalog.json) is written by
tools/catalog/gaming-packs.ts --write, which solves the packs and adds the consoles from
tools/catalog/gaming-consoles.json. Value is the lower of the regular and current price, rounded up
to the whole dollar, as the daily price job does (ceilToDollar).
"""
import csv
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
def cents(s: str) -> int:
    return round(float(s) * 100)


def dollars_up(s: str) -> int:
    return math.ceil(cents(s) / 100) * 100


STOP = {"the", "a", "an", "of", "and", "edition", "nintendo", "switch", "2", "playstation", "5", "ps5", "xbox", "series", "x", "s", "one", "for", "standard", "game"}


def same_product(name: str) -> str:
    """Title without marks, punctuation and platform words: two rows with this and the platform equal are one product."""
    return " ".join(t for t in re.findall(r"[a-z0-9]+", re.sub("[\u2122\u00ae\u00a9]", "", name).lower().replace("&", " and ")) if t not in STOP)


OWN_FLAG_STORES = {"stoneagegamer", "videogamesnewyork"}


def broken(r: dict) -> list[str]:
    """Every reason a catalog row may not be sold. The CSV is the evidence, so each rule reads it."""
    out = []
    if r.get("on_sale") == "yes" or re.search(r"\(You save", r.get("price_evidence") or "", re.I):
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
    # As tools/catalog/gaming-packs.ts reads it: limited availability or a backorder is not easy to buy after a win, and a
    # BigCommerce store (Stone Age Gamer) counts only its own "instock" flag, recorded as InStock.
    if r["retailer_id"] in OWN_FLAG_STORES:
        pass  # checked in main(): rows without the flag wait for a re-read and stay out of the packs (gaming-packs.ts)
    elif not re.search(r"^(InStock|In stock)|in stock|add to cart|usually ships", r["stock"], re.I) or re.search(r"out of stock|sold out|unavailable|pre-?order|backorder|expected in stock|limited ?availability", r["stock"], re.I):
        out.append(f"stock {r['stock']!r}")
    if not r["identifier"]:
        out.append("no identifier")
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
    unflagged = [r["key"] for r in rows if r["retailer_id"] in OWN_FLAG_STORES and r["stock"] != "InStock"]
    if unflagged:
        print(f"{len(unflagged)} rows wait for a re-read of the page's own stock flag; gaming-packs.ts leaves them out of the packs: " + ", ".join(unflagged))
    if problems:
        raise SystemExit("gaming-prices.csv breaks the catalog rules:\n" + "\n".join(problems))
    print(len(rows), "catalog rows pass; write the catalog with tools/catalog/gaming-packs.ts --write")

if __name__ == "__main__":
    main()
