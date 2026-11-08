"""Download the top candidates per SKU and tile them into labeled review sheets.

    python3 tools/dev-images/review.py <candidates.json> <workdir> [per_sku=4]

Writes <workdir>/src/<sku>/<n>.<ext> and <workdir>/sheet-<k>.png (10 SKUs per sheet,
one row each: label, then each candidate with its index and pixel size).
"""
import io, json, os, sys, urllib.request
from PIL import Image, ImageDraw, ImageFont

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "image/avif,image/webp,image/*,*/*"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()

def main(cands_path, work, per=4):
    cands = json.load(open(cands_path))
    os.makedirs(f"{work}/src", exist_ok=True)
    rows = []
    for key, entry in cands.items():
        got = []
        for n, url in enumerate(entry.get("urls", [])):
            if len(got) >= per:
                break
            try:
                data = fetch(url)
                im = Image.open(io.BytesIO(data))
                im.load()
            except Exception:
                continue
            if min(im.size) < 250:
                continue
            ext = (im.format or "jpg").lower().replace("jpeg", "jpg")
            os.makedirs(f"{work}/src/{key}", exist_ok=True)
            path = f"{work}/src/{key}/{n}.{ext}"
            open(path, "wb").write(data)
            got.append((n, im.convert("RGB"), url))
        rows.append((key, got))
        print(f"{key}: {len(got)} usable", flush=True)
    meta = {k: [{"n": n, "url": u, "size": im.size} for n, im, u in g] for k, g in rows}
    json.dump(meta, open(f"{work}/downloaded.json", "w"), indent=1)

    font = ImageFont.load_default(size=18)
    small = ImageFont.load_default(size=15)
    cell, label_w = 220, 300
    for s in range(0, len(rows), 10):
        chunk = rows[s:s + 10]
        sheet = Image.new("RGB", (label_w + cell * per, (cell + 24) * len(chunk)), "white")
        d = ImageDraw.Draw(sheet)
        for r, (key, got) in enumerate(chunk):
            y = r * (cell + 24)
            d.text((8, y + 8), key, fill="black", font=font)
            for c, (n, im, _) in enumerate(got):
                thumb = im.copy()
                thumb.thumbnail((cell - 8, cell - 8))
                x = label_w + c * cell
                sheet.paste(thumb, (x + (cell - thumb.width) // 2, y + 4))
                d.text((x + 4, y + cell + 2), f"#{n} {im.size[0]}x{im.size[1]}", fill="red", font=small)
            d.line([(0, y + cell + 22), (sheet.width, y + cell + 22)], fill="#ccc")
        sheet.save(f"{work}/sheet-{s // 10 + 1}.png")
        print(f"sheet-{s // 10 + 1}.png", flush=True)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 4)
