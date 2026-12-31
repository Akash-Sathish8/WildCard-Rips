"""Makes the makeup items (src/art/three/generators/makeup.ts) from their cut-out photos: every part takes its own
stretch of the picture, filled in where something stands before it, and once more without its lettering.
  python scripts/three-fit/makeup/build.py <folder with todo-makeup.json and photos/> [number ...]
Needs pillow, numpy and scipy. What each item is made of is in specs.py."""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(HERE + '/../../../three-items-makeup') + '/'


def near(a, known):
    """Fills what isn't known with the nearest thing that is."""
    i = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    return a[tuple(i)]


def smooth(a, known, n=400):
    """A soft membrane over the holes, from their edges."""
    out = near(a, known).astype(np.float32)
    lo, hi = np.where(~known.all(1))[0], np.where(~known.all(0))[0]
    if not len(lo): return out
    s = np.s_[max(0, lo[0] - 2):lo[-1] + 3, max(0, hi[0] - 2):hi[-1] + 3]
    w, k = out[s], known[s]
    for r in [16, 8, 4, 2] + [1] * n:
        b = np.stack([nd.uniform_filter(w[..., c], 2 * r + 1, mode='nearest') for c in range(3)], -1)
        w[~k] = b[~k]
    out[s] = w
    return out


def across(a, known, axis):
    """Straight across each hole, along one axis (0 down, 1 across)."""
    a = a.astype(np.float32).copy()
    if axis == 1: return across(a.swapaxes(0, 1), known.T, 0).swapaxes(0, 1)
    y = np.arange(a.shape[0])
    for x in np.where(~known.all(0))[0]:
        k = known[:, x]
        if k.sum() < 2: continue
        for c in range(3): a[~k, x, c] = np.interp(y[~k], y[k], a[k, x, c])
    return near(a, known | known.any(0)[None])


class Item:
    def __init__(self, src, entry, brand, **o):
        self.e, self.brand, self.o = entry, brand, o
        im = o.pop('image', None) or Image.open(f"{src}/photos/{entry['id']}.webp").convert('RGBA')
        self.a = np.asarray(im).astype(np.float32)
        self.h, self.w = self.a.shape[:2]
        self.parts, self.rects = [], {}

    def crop(self, name, img, x, y):
        self.rects[name] = (np.clip(img, 0, 255).astype(np.uint8), x, y)
        return name

    def mask(self, p, grow=0):
        m = Image.new('L', (self.w * 2, self.h * 2)); d = ImageDraw.Draw(m)
        if p.get('seen'): pts = p['seen']
        elif p.get('rows'):
            r = p['rows']; pts = [(q[1], q[0]) for q in r] + [(q[2], q[0]) for q in r[::-1]]
        elif p.get('box'):
            l, t, r, b, q = p['box']; d.rounded_rectangle([l * 2, t * 2, r * 2, b * 2], q * 2, fill=255); pts = None
        else: pts = list(zip(p['outline'][::2], p['outline'][1::2]))
        if pts: d.polygon([(x * 2, y * 2) for x, y in pts], fill=255)
        m = np.asarray(m.resize((self.w, self.h), Image.BOX)) > 127
        return nd.binary_dilation(m, iterations=grow) if grow else m

    def part(self, n, pic=True, text=(), clean=None, under=(), fill='near', inset=2, wipe=(), wipefill='smooth', **p):
        """`text`: boxes of lettering; `clean`: 'v' when every column is one colour, else how the lettering is filled.
        `under`: names of parts that stand before it. `wipe`: boxes that are filled in for good (`wipefill`)."""
        p = {'n': n, **p}
        if pic:
            m = self.mask(p)
            good = nd.binary_erosion(m, iterations=inset, border_value=0) & (self.a[..., 3] > 235)
            for u in under: good &= ~self.mask(next(q for q in self.parts if q['n'] == u), 3)
            for x0, y0, x1, y1 in wipe: good[int(y0):int(y1), int(x0):int(x1)] = False
            ys, xs = np.where(m); x0, y0, x1, y1 = max(0, xs.min() - 1), max(0, ys.min() - 1), xs.max() + 2, ys.max() + 2
            s = np.s_[y0:y1, x0:x1]
            a, k = self.a[s][..., :3], good[s]
            img = {'near': near, 'smooth': smooth, 'v': lambda a, k: across(a, k, 0), 'h': lambda a, k: across(a, k, 1)}[fill](a, k)
            p['pic'] = self.crop(n, img, x0, y0)
            if len(text) or clean:
                c = img.astype(np.float32).copy()
                if clean == 'v':
                    for q in (text or [(x0, y0, x1, y1)]):
                        t, b = int(q[1]) - y0, int(q[3]) - y0
                        c[max(0, t):b] = np.median(c[max(0, t):b], 0)[None]
                else:
                    k = np.ones(c.shape[:2], bool)
                    for q in text: k[max(0, int(q[1]) - y0):int(q[3]) - y0, max(0, int(q[0]) - x0):int(q[2]) - x0] = False
                    c = {'h': lambda: across(c, k, 1), 'd': lambda: across(c, k, 0), None: lambda: smooth(c, k)}[clean]()
                # Only the lettering itself differs: grain beside it would turn with it.
                ink = nd.binary_dilation(np.abs(img - c).max(-1) > 26, iterations=1)
                self.crop(n, np.where(ink[..., None], img, c), x0, y0)
                p['clean'] = self.crop(n + "'", c, x0, y0)
        p.pop('seen', None)
        self.parts.append(p)
        return p

    def save(self):
        used = {q for p in self.parts for q in [p.get('pic'), p.get('clean'), *(p.get('walls') or {}).values()] if q}
        rects = sorted(((n, *r) for n, r in self.rects.items() if n in used), key=lambda r: -r[1].shape[0])
        width = max(max(r[1].shape[1] for r in rects) + 4, int(np.sqrt(sum((r[1].shape[0] + 4) * (r[1].shape[1] + 4) for r in rects)) * 1.1))
        x = y = row = 0; at = {}
        for n, img, px, py in rects:
            h, w = img.shape[:2]
            if x + w + 4 > width: x, y, row = 0, y + row, 0
            at[n] = (x + 2, y + 2, w, h, px, py, w, h); x += w + 4; row = max(row, h + 4)
        width = max(a[0] + a[2] + 2 for a in at.values()); height = y + row
        sheet = np.zeros((height, width, 3), np.uint8)
        for n, img, *_ in rects:
            X, Y, w, h = at[n][:4]; sheet[Y - 2:Y + h + 2, X - 2:X + w + 2] = np.pad(img, ((2, 2), (2, 2), (0, 0)), 'edge')
        iid = self.e['id']; keys = {n: f'{i:x}' for i, n in enumerate(at)}
        Image.fromarray(sheet).save(OUT + iid + '.skin.webp', quality=self.o.pop('q', 90), method=6)
        flat = lambda v: round(v, 3) if isinstance(v, (float, np.floating)) else int(v) if isinstance(v, np.integer) else [flat(x) for x in v] if isinstance(v, (list, tuple)) else {k: flat(x) for k, x in v.items()} if isinstance(v, dict) else v
        parts = [flat({**p, **({k: keys[p[k]] for k in ('pic', 'clean') if p.get(k)}), **({'walls': {k: keys[v] for k, v in p['walls'].items()}} if p.get('walls') else {})}) for p in self.parts]
        item = {'v': 1, 'id': iid, 'title': self.e['title'], 'category': 'makeup', 'brand': self.brand, 'skin': {'file': iid + '.skin.webp', 'width': width, 'height': height},
                'parted': {'size': [self.w, self.h], 'pics': {keys[n]: [int(v) for v in a] for n, a in at.items()}, 'parts': parts, **self.o}}
        text = json.dumps(item, separators=(',', ':'), ensure_ascii=False)
        open(OUT + iid + '.json', 'w').write(text + '\n')
        print(self.e['id'][7:50], len(text), os.path.getsize(OUT + iid + '.skin.webp'))


def main():
    import specs
    src = sys.argv[1]; todo = json.load(open(src + '/todo-makeup.json'))
    for i in [int(v) for v in sys.argv[2:]] or sorted(specs.SPECS):
        brand, make, o = specs.SPECS[i]
        it = Item(src, todo[i], brand, **o); make(it); it.save()


if __name__ == '__main__':
    sys.path.insert(0, HERE); main()
