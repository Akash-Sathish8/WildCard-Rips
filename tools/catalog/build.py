"""Build docs/fragrance-catalog.json (v2) from the curated bottles plus a FragranceNet harvest.

    python3 tools/catalog/build.py tools/catalog/data/harvest.json docs/fragrance-catalog.json

harvest.json: [[designer, line, conc, gender, reviews, score, family, launched, [[sku, ml, price], ...]], ...]
(collected from FragranceNet's listing and product data in a browser tab; prices are their
retail "our price", used here as an illustrative market value).

Curated items (the original 40, including niche and vintage bottles) always win a key
collision. Packs are split by audience (For Him / For Her). Each pack's pool is filled by gender and price band, most-reviewed first, and its
mockWeights are solved at the configured pack target (the API seed re-solves its own weights).
"""
import json, math, re, sys, unicodedata

# FragranceNet designer names -> the name people use on a label.
BRAND = {
    "Christian Dior": "Dior", "Gianni Versace": "Versace", "Dolce & Gabbana": "Dolce & Gabbana",
    "Yves Saint Laurent": "Yves Saint Laurent", "Calvin Klein": "Calvin Klein", "Hugo Boss": "Hugo Boss",
    "Paco Rabanne": "Rabanne", "Jean Paul Gaultier": "Jean Paul Gaultier", "Carolina Herrera": "Carolina Herrera",
    "Giorgio Armani": "Giorgio Armani", "Tom Ford": "Tom Ford", "Creed": "Creed", "Viktor & Rolf": "Viktor & Rolf",
    "Thierry Mugler": "Mugler", "Mont Blanc": "Montblanc", "Estee Lauder": "Estée Lauder", "Lancome": "Lancôme",
    "Guy Laroche": "Guy Laroche", "Hermes": "Hermès", "Chloe": "Chloé", "Maison Francis Kurkdjian": "Maison Francis Kurkdjian",
    "Maison Francis": "Maison Francis Kurkdjian",
}
# Prefixes FragranceNet puts in front of line names, longest first per brand.
PREFIX = {
    "Dolce & Gabbana": ["D & G", "Dolce & Gabbana", "Dolce and Gabbana"],
    "Dior": ["Christian Dior", "Dior"],
    "Versace": ["Gianni Versace", "Versace"],
    "Yves Saint Laurent": ["Yves Saint Laurent", "YSL"],
    "Rabanne": ["Paco Rabanne", "Rabanne"],
    "Calvin Klein": ["Calvin Klein", "CK"],
    "Carolina Herrera": ["Carolina Herrera", "CH", "Ch"],
    "Mugler": ["Thierry Mugler", "Mugler"],
    "Montblanc": ["Mont Blanc", "Montblanc"],
    "Maison Francis Kurkdjian": ["Maison Francis Kurkdjian", "Maison Francis"],
}

def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")

def key_of(brand, name, conc, ml, year=None):
    return slug(f"{brand}-{name}-{conc}-{ml}" + (f"-{year}" if year else ""))

# How the retailer's feed spells a name -> how the house does. Only what's shown changes:
# keys keep the feed's spelling, so photos and seeded rows still match.
DISPLAY = [(re.compile(r"^Jadore\b"), "J'adore")]

def display(name):
    for pattern, proper in DISPLAY:
        name = pattern.sub(proper, name)
    return name

def split_name(designer, line):
    brand = BRAND.get(designer, designer)
    prefixes = PREFIX.get(brand, []) + [designer, brand]
    name = line
    for p in sorted(set(prefixes), key=len, reverse=True):
        if name.lower().startswith(p.lower() + " "):
            name = name[len(p):].strip()
            break
    # "Libre Yves Saint Laurent" -> "Libre"
    for p in sorted(set(prefixes), key=len, reverse=True):
        if name.lower().endswith(" " + p.lower()):
            name = name[: -len(p)].strip()
            break
    # "Alexandria Ii" -> "Alexandria II"
    name = re.sub(r"\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii)\b", lambda m: m.group(1).upper(), name)
    return brand, name or line

def solve(fmvs, price, target=0.90, centered=False):
    """Weights proportional to (min/fmv)^alpha, alpha by bisection; alpha may go negative."""
    mn = min(fmvs)
    shape = [1 + 7 * math.exp(-0.5 * ((v / price - 1) / 0.16) ** 2) if centered else 1 for v in fmvs]
    def weights(a):
        raw = [(mn / v) ** a * factor for v, factor in zip(fmvs, shape)]
        top = max(raw)
        return [max(1, math.floor(1_000_000 * (r / top) + 0.5)) for r in raw]
    def ev(w):
        return sum(wi * v for wi, v in zip(w, fmvs)) / sum(w) / price
    lo, hi = (-24.0, 24.0) if centered else (-8.0, 8.0)
    for _ in range(80):
        mid = (lo + hi) / 2
        if ev(weights(mid)) > target:
            lo = mid
        else:
            hi = mid
    w = weights((lo + hi) / 2)
    return w, ev(w)

# Two shelves, one per audience. Each mirrors the same four tiers; a pack's pool only draws
# its audience's bottles plus unisex ones. Both Aces are $250: the best bottle FragranceNet sells
# (Creed Absolu Aventus, $857 retail) would be under 2x a $500 price.
# ev: the pack's payout target in percent (default 90). The Aces pay 85%: niche bottles carry no
# retail markup over FragranceNet's price, so a shipped Ace hit cost ~97% of its value (2026-12-11).
PACKS = [
    dict(slug="minis", name="Deuce", tier="minis", audience="him", price=15, pool="minis",
         description="Minis from the houses everyone knows."),
    dict(slug="daily-wear", name="Jack", tier="starter", audience="him", price=25, pool="starter",
         description="Everyday colognes and minis, with a shot at niche."),
    dict(slug="designer-edit", name="King", tier="core", audience="him", price=100, pool="core",
         description="Full-size designer bottles, with niche houses at the top."),
    dict(slug="niche-reserve", name="Ace", tier="elite", audience="him", price=250, pool="elite", ev=85,
         description="Niche and luxury houses, up to Creed Absolu Aventus."),
    dict(slug="her-minis", name="Deuce", tier="minis", audience="her", price=15, pool="her-minis",
         description="Minis of the perfumes everyone knows."),
    dict(slug="her-daily-wear", name="Jack", tier="starter", audience="her", price=25, pool="her-starter",
         description="Everyday perfumes and minis, with a shot at niche."),
    dict(slug="her-designer-edit", name="King", tier="core", audience="her", price=100, pool="her-core",
         description="Full-size designer perfumes, with niche houses at the top."),
    dict(slug="her-niche-reserve", name="Ace", tier="elite", audience="her", price=250, pool="her-elite", ev=85,
         description="Niche and luxury houses, from Kurkdjian to Bond No. 9."),
]

HIM = {"men", "unisex"}
HER = {"women", "unisex"}

# pool -> (genders, min $, max $, ml filter, cap on harvested items)
BANDS = {
    "minis": (HIM, 5, 120, lambda ml: ml <= 15, 480),
    "starter": (HIM, 8, 260, lambda ml: True, 420),
    "core": (HIM, 40, 700, lambda ml: ml >= 30, 360),
    "elite": (HIM, 140, 3000, lambda ml: ml >= 30, 220),
    "her-minis": (HER, 5, 120, lambda ml: ml <= 15, 480),
    "her-starter": (HER, 8, 260, lambda ml: True, 420),
    "her-core": (HER, 40, 700, lambda ml: ml >= 30, 360),
    "her-elite": (HER, 140, 3000, lambda ml: ml >= 30, 220),
}

def main(harvest_path, catalog_path):
    old = json.load(open(catalog_path))
    curated_pools = old["pools"] if old.get("version") == 2 else {k: v for k, v in old.items() if k != "packs"}
    curated = {}
    membership = {}
    for pool, items in curated_pools.items():
        for i in items:
            if i.get("source") == "fragrancenet":
                continue
            i = dict(i)
            i.setdefault("key", key_of(i["brand"], i["name"], i["conc"], i["ml"], i.get("year")))
            curated[i["key"]] = i
            membership.setdefault(pool, []).append(i["key"])

    harvested = {}
    for designer, line, conc, gender, reviews, score, family, launched, picks in json.load(open(harvest_path)):
        brand, name = split_name(designer, line)
        if launched and launched < 1975:
            launched = None  # usually brand history in the description, not this line's launch
        for sku, ml, price in picks:
            if not price or price <= 0 or ml < 4:
                continue  # under 4 ml is a sample vial, not a bottle
            k = key_of(brand, name, conc, ml)
            if k in curated or k in harvested:
                continue
            item = dict(key=k, brand=brand, name=display(name), conc=conc, ml=int(ml), condition="sealed", family=family,
                        guideCents=int(round(price * 100)), units=1, gender=gender, source="fragrancenet", sku=str(sku),
                        reviews=reviews, rating=score)
            if launched:
                item["launched"] = launched
            harvested[k] = item

    pools = {}
    # Preserve reviewed targets and profiles on re-harvest.
    settings = {p["slug"]: p for p in old.get("packs", [])}
    for pack in PACKS:
        previous = settings.get(pack["slug"], {})
        for field in ("ev", "classicShape"):
            if field in previous:
                pack[field] = previous[field]
        p = pack["pool"]
        genders, lo, hi, ml_ok, cap = BANDS[p]
        chosen = [dict(curated[k]) for k in membership.get(p, [])]
        cands = [i for i in harvested.values()
                 if i["gender"] in genders and lo * 100 <= i["guideCents"] <= hi * 100 and ml_ok(i["ml"])]
        cands.sort(key=lambda i: -i["reviews"])
        chosen += [dict(i) for i in cands[:cap]]
        fmvs = [i.get("guideCents") or i["guide"] * 100 for i in chosen]
        weights, ev = solve(fmvs, pack["price"] * 100, pack.get("ev", 90) / 100, pack.get("classicShape") == "centered")
        for i, w in zip(chosen, weights):
            i["mockWeight"] = w
        chosen.sort(key=lambda i: -(i.get("guideCents") or i["guide"] * 100))
        pools[p] = chosen
        print(f"{pack['audience']:<4} {pack['name']:<14} ${pack['price']:>4}  {len(chosen):>4} items  EV {ev * 100:.2f}%")

    out = {"version": 2, "packs": PACKS, "pools": pools}
    json.dump(out, open(catalog_path, "w"), indent=1, ensure_ascii=False)
    print(f"curated {len(curated)}, harvested {len(harvested)} SKUs, unique across pools "
          f"{len({i['key'] for v in pools.values() for i in v})}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
