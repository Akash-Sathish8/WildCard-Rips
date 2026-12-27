"""Check every catalog bottle against FragranceNet's product pages and price it at retail.

    python3 tools/catalog/fn_verify.py <rows.txt> [--as-of 2026-12-11]

rows.txt holds one line per FragranceNet SKU read from its product pages (the page's
__NEXT_DATA__ skuList), `sku:retail_cents:our_cents:flags:variant:ml`, where flags are
T tester, U unboxed, V travel spray, R refill, O out of stock, W a warning on the page
(e.g. "original bottle not included": FragranceNet's own decant), G gift set,
L limited, S retail price shown, C clearance.

A bottle stays only if FragranceNet sells exactly what the catalog says: the same SKU, the
same concentration, the same size (within 2 ml or 5%), sealed (not a tester, unboxed, refill,
decant or set). Everything else is written to docs/catalog-removed.txt with the reason.

Retail = the retail price FragranceNet shows on the page (flag S), or its own price when it shows
none (an unshown retailPrice is a placeholder: 99.00 or 25.00 on most such lines). A shown retail
below FragranceNet's own price is an old MSRP, so the higher of the two wins; one over 3x its price
is capped at 3x. Cost = FragranceNet's price.

Writes:
  docs/catalog-prices.csv        retail_cents and cost_cents for every kept bottle
  docs/catalog-removed.txt       product keys taken out, with the reason (for ops pool:remove)
  docs/fragrance-feed.csv        the reprice feed (ops reprice --feed ... --category fragrances)
and removes the dropped bottles from docs/fragrance-catalog.json. Then run prices.py apply.
"""
import csv, json, os, re, sys
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CATALOG = os.path.join(ROOT, "docs", "fragrance-catalog.json")
PRICES = os.path.join(ROOT, "docs", "catalog-prices.csv")
REMOVED = os.path.join(ROOT, "docs", "catalog-removed.txt")
FEED = os.path.join(ROOT, "docs", "fragrance-feed.csv")

CONC = {
    "eau de toilette": "edt",
    "eau de parfum": "edp",
    "parfum": "parfum",
    "pure perfume": "parfum",
    "perfume": "parfum",
    "elixir": "parfum",
    "extrait de parfum": "extrait",
    "extrait": "extrait",
    "eau de cologne": "cologne",
    "cologne": "cologne",
    "eau fraiche": "edt",
}
# Same thing under two names in the catalog.
SAME = [{"parfum", "extrait"}]


def conc_of(variant: str):
    v = variant.lower().strip()
    if v in CONC:
        return CONC[v]
    for name, code in sorted(CONC.items(), key=lambda kv: -len(kv[0])):
        if v.startswith(name):
            return code
    return None


def ml_of(text: str):
    m = re.search(r"([\d.]+)\s*ml", text.lower())
    return float(m.group(1)) if m else None


# A shown retail over 3x FragranceNet's price is the full bottle's MSRP on a mini or an old list
# price (Nirvana Bourbon 10 ml "retail" $75 at $12.99): capped there.
MAX_RETAIL_MARKUP = 3


def retail_of(f):
    shown = max(f["retail"], f["our"]) if "S" in f["flags"] else f["our"]
    return min(shown, f["our"] * MAX_RETAIL_MARKUP)


def same_conc(a, b):
    return a == b or any(a in s and b in s for s in SAME)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    as_of = sys.argv[sys.argv.index("--as-of") + 1] if "--as-of" in sys.argv else date.today().isoformat()
    fn = {}
    for line in open(sys.argv[1]):
        line = line.strip()
        if not line:
            continue
        if not line[0].isdigit():
            continue
        sku, retail, our, flags, variant, ml = line.split(":", 5)
        fn[sku] = {"retail": int(retail), "our": int(our), "flags": flags, "variant": variant, "ml": ml}

    catalog = json.load(open(CATALOG))
    items = {}
    for pool in catalog["pools"].values():
        for i in pool:
            items.setdefault(i["key"], i)

    keep, removed = {}, {}
    for key, i in items.items():
        sku = i.get("sku")
        if not sku:
            removed[key] = "no FragranceNet SKU (entered by hand)"
            continue
        f = fn.get(sku)
        if not f:
            removed[key] = f"not on FragranceNet's product pages now (SKU {sku})"
            continue
        why = []
        if "V" in f["flags"] or "W" in f["flags"]:
            why.append("FragranceNet travel-spray decant (not the brand's own bottle)")
        if "T" in f["flags"] and i.get("condition") != "tester":
            why.append("tester")
        if "U" in f["flags"] and i.get("condition") != "unboxed":
            why.append("unboxed")
        if "R" in f["flags"]:
            why.append("refill")
        if "G" in f["flags"]:
            why.append("gift set")
        c = conc_of(f["variant"])
        if c is None or not same_conc(c, i["conc"]):
            why.append(f"concentration: FragranceNet sells {f['variant'] or '?'}, catalog says {i['conc']}")
        ml = ml_of(f["ml"])
        if ml is None or abs(ml - i["ml"]) > max(2, 0.05 * i["ml"]):
            why.append(f"size: FragranceNet {f['ml'] or '?'}, catalog {i['ml']} ml")
        if f["our"] <= 0:
            why.append("no price")
        if why:
            removed[key] = "; ".join(why)
        else:
            keep[key] = f

    # Prices CSV: every kept bottle at retail; dropped bottles leave the file.
    rows = []
    for key, f in sorted(keep.items()):
        i = items[key]
        rows.append({
            "key": key, "brand": i["brand"], "name": i["name"], "conc": i["conc"], "ml": i["ml"],
            "retail_cents": retail_of(f), "cost_cents": f["our"],
            "cost_source": f"FragranceNet price, {as_of}",
        })
    with open(PRICES, "w", newline="") as out:
        w = csv.DictWriter(out, fieldnames=["key", "brand", "name", "conc", "ml", "retail_cents", "cost_cents", "cost_source"])
        w.writeheader()
        w.writerows(rows)

    with open(FEED, "w", newline="") as out:
        w = csv.writer(out)
        w.writerow(["product_key", "retail_cents", "cost_cents", "in_stock", "source", "as_of"])
        for key, f in sorted(keep.items()):
            w.writerow([key, retail_of(f), f["our"], "false" if "O" in f["flags"] else "true", "fragrancenet", as_of])

    with open(REMOVED, "w") as out:
        out.write(f"# Bottles taken out of the catalog and every pack on {as_of}: not what FragranceNet sells.\n")
        out.write("# One product key per line, then the reason after a tab. ops pool:remove reads the first column.\n")
        for key in sorted(removed):
            out.write(f"{key}\t{removed[key]}\n")

    for name, pool in catalog["pools"].items():
        catalog["pools"][name] = [i for i in pool if i["key"] in keep]
    json.dump(catalog, open(CATALOG, "w"), indent=1, ensure_ascii=False)

    reasons = {}
    for r in removed.values():
        head = r.split(" (")[0].split(":")[0].split(";")[0]
        reasons[head] = reasons.get(head, 0) + 1
    print(f"{len(items)} bottles: {len(keep)} kept, {len(removed)} removed")
    for r, n in sorted(reasons.items(), key=lambda kv: -kv[1]):
        print(f"  {n:5}  {r}")
    print(f"out of stock (kept; they stay winnable and a win is bought elsewhere): {sum(1 for f in keep.values() if 'O' in f['flags'])}")
    for name, pool in catalog["pools"].items():
        print(f"  pool {name:<12} {len(pool)} left")


if __name__ == "__main__":
    main()
