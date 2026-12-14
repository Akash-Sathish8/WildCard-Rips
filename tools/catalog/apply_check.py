#!/usr/bin/env python3
"""Apply a price and stock check to a category catalog built by build_category.py.

    python3 tools/catalog/apply_check.py lego tools/catalog/data/check-lego-2026-12-11.psv
    python3 tools/catalog/apply_check.py lego tools/catalog/data/check-lego-2026-12-11.psv --dry-run

Input: one row per catalog product, read off the retailer's own product page (at human pace,
through a signed-in Chrome, like the harvest):

    retailerSku|regular price|stock        stock = in | backorder | out | gone

Regular price = the retailer's full price today; a sale price is ignored (docs/decisions.md,
2026-11-24: value = the retailer's full price rounded up, cost = the same).

- value and cost become that price rounded up to the dollar;
- `gone` products (sold out for good, or the page was removed) leave the catalog and every pool;
- writes tools/catalog/data/<category>-feed.csv for `ops reprice --feed ... --category <id>`
  (`out` rows carry in_stock=false: the pack drops them until a later check finds them back),
  and <category>-gone.txt, the keys for `ops pool:remove --keys`.

A product without a row keeps its price and is listed. Then run the category's tests: they
re-solve every pack on the new prices.
"""
import argparse
import json
import math
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / "tools/catalog/data"
CATALOGS = {
    "tech": "packages/categories/retail/data/tech.json",
    "golf": "packages/categories/retail/data/golf.json",
    "lego": "packages/categories/retail/data/lego.json",
    "wallets": "packages/categories/bags/data/wallets.json",
    "bags": "packages/categories/bags/data/catalog.json",
    "makeup": "packages/categories/makeup/data/catalog.json",
}
STOCK = {"in", "backorder", "out", "gone"}


def dollars_up(price):
    return int(math.ceil(float(price) - 1e-9))


def read_check(path):
    rows = {}
    for n, line in enumerate(path.read_text().splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        cells = [c.strip() for c in line.split("|")]
        if len(cells) != 3 or cells[2] not in STOCK:
            sys.exit(f"{path.name} line {n}: want retailerSku|regular price|in, backorder, out or gone")
        sku, price, stock = cells
        if sku in rows:
            sys.exit(f"{path.name} line {n}: {sku} is listed twice")
        if stock != "gone" and not float(price or 0) > 0:
            sys.exit(f"{path.name} line {n}: {sku} needs a price")
        rows[sku] = (float(price) if price else None, stock)
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("category", choices=sorted(CATALOGS))
    ap.add_argument("check", type=pathlib.Path)
    ap.add_argument("--as-of", help="date of the check, YYYY-MM-DD (default: from the file name)")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    target = ROOT / CATALOGS[args.category]
    catalog = json.loads(target.read_text())
    check = read_check(args.check)
    as_of = args.as_of or args.check.stem[-10:]

    unknown = sorted(set(check) - {p["retailerSku"] for p in catalog["products"].values()})
    if unknown:
        sys.exit(f"not in the {args.category} catalog: {', '.join(unknown)}")

    moved, gone, out, unchecked, feed = [], [], [], [], []
    for key, p in sorted(catalog["products"].items()):
        row = check.get(p["retailerSku"])
        if row is None:
            unchecked.append(key)
            continue
        price, stock = row
        if stock == "gone":
            gone.append(key)
            continue
        value = dollars_up(price) * 100
        if value != p["valueCents"]:
            moved.append((key, p["valueCents"], value))
        p["valueCents"] = p["costCents"] = value
        if stock == "out":
            out.append(key)
        feed.append(f"{key},{round(price * 100)},{round(price * 100)},{'false' if stock == 'out' else 'true'},{p['retailer']},{as_of}")

    for key in gone:
        del catalog["products"][key]
    for name, keys in catalog["pools"].items():
        catalog["pools"][name] = [k for k in keys if k not in gone]
        if not catalog["pools"][name]:
            sys.exit(f"pool {name} would be empty")

    print(f"{args.category}: {len(check)} checked, {len(moved)} prices moved, {len(out)} out of stock, {len(gone)} gone, {len(unchecked)} not checked")
    for key, was, now in moved:
        print(f"  ${was // 100} -> ${now // 100}  {key}")
    for key in gone:
        print(f"  gone  {key}")
    for key in unchecked:
        print(f"  not checked  {key}")
    for name, keys in catalog["pools"].items():
        left = [k for k in keys if k not in out]
        print(f"  {name}: {len(keys)} products, {len(left)} in stock")
    if args.dry_run:
        return

    target.write_text(json.dumps(catalog, ensure_ascii=False, indent=1) + "\n")
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / f"{args.category}-feed.csv").write_text("product_key,retail_cents,cost_cents,in_stock,source,as_of\n" + "\n".join(feed) + "\n")
    (DATA / f"{args.category}-gone.txt").write_text("".join(f"{k}\n" for k in gone))
    print(f"  wrote {target.relative_to(ROOT)}, {args.category}-feed.csv, {args.category}-gone.txt")


if __name__ == "__main__":
    main()
