"""Cut out the chosen candidate for each SKU and install it as a dev placeholder.

    python3 tools/dev-images/finalize.py <selection.json> <workdir> <app-bottles-dir> <manifest.json>

selection.json: {sku_key: {"n": <candidate index>, "pick": "all|largest|leftmost|rightmost",
                          "crop": [x0, y0, x1, y1]}}  (crop: optional fractions, applied first,
                          for shots where bottle and box touch and read as one subject)
or {sku_key: {"same_as": <other sku_key>}} to reuse another SKU's cutout (same bottle design).
Writes <app-bottles-dir>/<sku_key>.png and a manifest of source URLs (tracked in git; the
images themselves are not).
"""
import glob, json, os, shutil, subprocess, sys, tempfile
from PIL import Image

def main(sel_path, work, out_dir, manifest_path):
    sel = json.load(open(sel_path))
    meta = json.load(open(f"{work}/downloaded.json"))
    os.makedirs(out_dir, exist_ok=True)
    manifest = {}
    cutout = os.path.join(os.path.dirname(__file__), "..", "cutout", "cutout.swift")
    for key, choice in sel.items():
        if "same_as" in choice:
            continue
        files = glob.glob(f"{work}/src/{key}/{choice['n']}.*")
        if not files:
            print(f"{key}: candidate #{choice['n']} missing", flush=True)
            continue
        out = f"{out_dir}/{key}.png"
        # Flatten onto white first: brand PNGs often arrive with transparency, and Vision
        # reads transparent (black) pixels as part of the scene.
        im = Image.open(files[0])
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            rgba = im.convert("RGBA")
            flat = Image.new("RGB", rgba.size, "white")
            flat.paste(rgba, mask=rgba.split()[3])
            im = flat
        else:
            im = im.convert("RGB")
        if "crop" in choice:
            x0, y0, x1, y1 = choice["crop"]
            im = im.crop((int(x0 * im.width), int(y0 * im.height), int(x1 * im.width), int(y1 * im.height)))
        src = os.path.join(tempfile.mkdtemp(), f"{key}.png")
        im.save(src)
        res = subprocess.run(["swift", cutout, src, out, "--pick", choice.get("pick", "largest"), "--max", "1200"],
                             capture_output=True, text=True)
        print(res.stdout.strip() or res.stderr.strip(), flush=True)
        url = next((m["url"] for m in meta.get(key, []) if m["n"] == choice["n"]), None)
        manifest[key] = {"source": url, "pick": choice.get("pick", "largest")}
    for key, choice in sel.items():
        if "same_as" in choice and os.path.exists(f"{out_dir}/{choice['same_as']}.png"):
            shutil.copy(f"{out_dir}/{choice['same_as']}.png", f"{out_dir}/{key}.png")
            manifest[key] = {"same_as": choice["same_as"]}
            print(f"{key}: same bottle as {choice['same_as']}", flush=True)
    json.dump(dict(sorted(manifest.items())), open(manifest_path, "w"), indent=1)

if __name__ == "__main__":
    main(*sys.argv[1:5])
