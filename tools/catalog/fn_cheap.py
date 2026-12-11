"""Add FragranceNet's cheapest genuine minis to the catalog, so the Deuce has real bottles near its
price on retail values.

No sample vials: a $10 Deuce needed them to reach its payout (3 in 4 pulls were a vial), so on
2026-12-11 the Deuce went to $15 with minis only.

    python3 tools/catalog/fn_cheap.py <cheap.txt> <rows.txt>

cheap.txt: one line per FragranceNet variant at $15 or less, read from the product pages,
`sku:retail_cents:our_cents:flags:variant:size:/path~gender:name` (flags as in fn_verify.py).
Kept: perfume concentrations only (no body sprays, mists, oils, sets, vials), not a tester,
unboxed, refill, decant or out of stock, with a size on the page, on a line the harvest knows (for
the family and launch year). Bottles up to 15 ml go to minis / her-minis, larger ones to
starter / her-starter, by the page's gender (unisex: both shelves).

Each added SKU is appended to rows.txt in fn_verify.py's format, so fn_verify keeps and prices it.
Run before fn_verify.py.
"""
import json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402
import fn_verify  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HARVEST = os.path.join(ROOT, "..", "rip-platform", "tools", "catalog", "data", "harvest.json")
NOT_PERFUME = re.compile(r"\b(hair|mist|roll|oil|body|perfumed spray|deodorant|set|refill|tester|unboxed|lotion|gel|soap)\b", re.I)
# Looked at and left out: no bottle photo on FragranceNet's CDN, or a foil sachet sold as a "vial".
SKIP = {
    "liz-claiborne-bora-bora-cologne-5": "no photo",
    "dolce-gabbana-the-one-edp-1-vial": "no photo",
    "aquolina-pink-sugar-edt-1-vial": "no photo",
    "mercedes-benz-the-move-edt-1-vial": "a foil sachet, not a vial",
}
SHELVES = {"men": ["him"], "women": ["her"], "unisex": ["him", "her"]}
POOLS = {("him", True): "minis", ("her", True): "her-minis", ("him", False): "starter", ("her", False): "her-starter"}


def main(cheap_path, rows_path):
    by_line = {}
    for designer, line, conc, gender, reviews, score, family, launched, picks in json.load(open(HARVEST)):
        by_line.setdefault(build.slug(line), (designer, line, gender, reviews, score, family, launched))
    catalog = json.load(open(fn_verify.CATALOG))
    have = {i["key"] for pool in catalog["pools"].values() for i in pool}
    added, rows = {}, []
    for line in open(cheap_path):
        if not line[0].isdigit():
            continue
        sku, retail, our, flags, variant, size, path, name = line.rstrip("\n").split(":", 7)
        path, gender = path.split("~")
        conc = fn_verify.conc_of(variant)
        if not conc or NOT_PERFUME.search(name) or set(flags) & set("TURWGOV"):
            continue
        m = re.search(r"([\d.]+)\s*ml", size)
        if not m:
            continue  # "Vial On Card" with no size: we'd be guessing what it is
        ml = max(1, round(float(m.group(1))))
        h = by_line.get(path.split("/")[3])
        if not h:
            continue
        designer, fn_line, h_gender, reviews, score, family, launched = h
        brand, nm = build.split_name(designer, fn_line)
        vial = "vial" in size or "vial" in name.lower()
        if vial:
            continue
        key = build.key_of(brand, nm, conc, ml) + ("-vial" if vial else "")
        if key in have or key in added or key in SKIP:
            continue
        gender = gender if gender in SHELVES else h_gender
        f = {"retail": int(retail), "our": int(our), "flags": flags}
        item = dict(key=key, brand=brand, name=build.display(nm), conc=conc, ml=ml, condition="sealed", family=family,
                    guideCents=int(our), retailCents=fn_verify.retail_of(f), units=1, gender=gender,
                    source="fragrancenet", sku=sku, reviews=reviews, rating=score)
        if launched and launched >= 1975:
            item["launched"] = launched
        if vial:
            item["vial"] = True
        added[key] = item
        rows.append(f"{sku}:{retail}:{our}:{flags}:{variant}:{size}")
        for shelf in SHELVES[gender]:
            catalog["pools"][POOLS[(shelf, ml <= 15)]].append(dict(item, mockWeight=1))
    json.dump(catalog, open(fn_verify.CATALOG, "w"), indent=1, ensure_ascii=False)
    with open(rows_path, "a") as out:
        out.write("\n".join(rows) + "\n")
    print(f"added {len(added)} products ({sum(1 for k in added if k.endswith('-vial'))} vials)")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
