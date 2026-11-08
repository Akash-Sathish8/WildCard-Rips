"""Collect candidate product-photo URLs for every catalog SKU (dev placeholders).

Queries UPCitemdb's free search for each SKU and keeps image URLs from listings whose
title matches the fragrance line and concentration. Output: JSON {sku_key: [urls...]},
best-guess quality first. Images found this way belong to their owners; they are dev
placeholders only (see docs/image-credits.md).

    python3 tools/dev-images/gather.py docs/fragrance-catalog.json out/candidates.json
"""
import json, re, sys, time, urllib.parse, urllib.request

CONC = {"cologne": "eau de cologne", "edt": "eau de toilette", "edp": "eau de parfum", "parfum": "parfum", "extrait": "extrait"}
# Retail CDNs that serve clean studio shots, best first; resize params bumped where supported.
RANK = ["macysassets", "bloomingdalesassets", "nordstrommedia", "sephora", "fragrancex", "walmartimages", "fragrancenet", "cdnsbn"]

def key(i):
    k = f"{i['brand']}-{i['name']}-{i['conc']}-{i['ml']}" + (f"-{i['year']}" if i.get("year") else "")
    k = k.lower().replace("ò", "o").replace("é", "e")
    return re.sub(r"[^a-z0-9]+", "-", k).strip("-")

def upscale(u):
    u = re.sub(r"wid=\d+", "wid=1600", u)
    u = re.sub(r"([?&])w=\d+", r"\1w=1600", u)
    u = re.sub(r"odnHeight=\d+&odnWidth=\d+", "odnHeight=1500&odnWidth=1500", u)
    return u

def rank(u):
    for i, host in enumerate(RANK):
        if host in u:
            return i
    return len(RANK)

def search(q):
    url = "https://api.upcitemdb.com/prod/trial/search?" + urllib.parse.urlencode({"s": q, "match_mode": "0", "type": "product"})
    req = urllib.request.Request(url, headers={"User-Agent": "rip-dev/0.1"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)

def main(catalog_path, out_path):
    cat = json.load(open(catalog_path))
    skus = {}
    for pool in ("starter", "core", "elite"):
        for i in cat[pool]:
            skus.setdefault(key(i), i)
    out = {}
    try:
        out = json.load(open(out_path))
    except Exception:
        pass
    for k, i in skus.items():
        if out.get(k):
            continue
        conc = CONC[i["conc"]]
        q = f"{i['brand']} {i['name']} {conc} {i['ml']}ml"
        try:
            d = search(q)
        except Exception as e:
            print(f"{k}: search failed: {e}", flush=True)
            time.sleep(12)
            continue
        name = i["name"].lower().replace("ò", "o")
        urls = []
        for it in d.get("items", []):
            t = (it.get("title") or "").lower().replace("ò", "o")
            if name.split()[0] not in t:
                continue
            if any(w in t for w in ("empty", "used", "sample", "decant", "gift set", "set ", "tester") ) and i["condition"] != "tester":
                continue
            for u in it.get("images", []):
                if u.startswith("http") and u not in urls:
                    urls.append(u)
        urls.sort(key=rank)
        out[k] = {"query": q, "urls": [upscale(u) for u in urls[:10]]}
        print(f"{k}: {len(urls)} candidates", flush=True)
        json.dump(out, open(out_path, "w"), indent=1)
        time.sleep(11)  # trial tier allows ~6 requests a minute
    json.dump(out, open(out_path, "w"), indent=1)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
