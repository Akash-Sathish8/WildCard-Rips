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
        im = o.pop('image')(src) if 'image' in o else Image.open(f"{src}/photos/{entry['id']}.webp").convert('RGBA')
        self.a = np.asarray(im).astype(np.float32)
        self.h, self.w = self.a.shape[:2]
        self.parts, self.rects, self.seen = [], {}, {}

    def crop(self, name, img, x, y, w=None, h=None):
        """`w`, `h`: how large the picture lies on the part, when that isn't its own size."""
        self.rects[name] = (np.clip(img, 0, 255).astype(np.uint8), x, y, w or img.shape[1], h or img.shape[0])
        return name

    # The eye stands in front of `cx`, `cy`, at `f` from the plane `zc`; a picture falls on tilted things from there.
    def seen_from(self, zc, f=2.75):
        self.o['lens'] = [self.w / 2, self.h / 2, zc, f * max(self.h, self.w * .9)]

    def on(self, pts, z=0.):
        """Photo points to where they are at depth `z`, still down the page."""
        if 'lens' not in self.o: return [tuple(p) for p in pts]
        cx, cy, zc, f = self.o['lens']; k = (zc + f - z) / f
        return [(cx + (x - cx) * k, cy + (y - cy) * k) for x, y in pts]

    def plate(self, n, pts, normal, through, inset=2, **p):
        """A flat part that isn't square to the eye: its outline in the photo, the way it faces (across, up, toward), a point on it (photo x, y, and z)."""
        N = np.array(normal, float); N /= np.linalg.norm(N)
        b, c = np.arctan2(np.hypot(N[0], N[1]), N[2]), np.arctan2(N[1], N[0])
        R = np.array([[np.cos(c), -np.sin(c), 0], [np.sin(c), np.cos(c), 0], [0, 0, 1]]) @ np.array([[np.cos(b), 0, np.sin(b)], [0, 1, 0], [-np.sin(b), 0, np.cos(b)]])
        (X, Y), Z = self.on([through[:2]], through[2])[0], through[2]
        P = np.array([X, self.h - Y, Z]); out = []
        cx, cy, zc, f = self.o.get('lens', [0, 0, 0, 1e9])
        for x, y in pts:
            at, eye = np.array([x, self.h - y, zc]), np.array([cx, self.h - cy, zc + f]) if f < 1e8 else np.array([x, self.h - y, 1e5])
            d = at - eye; q = R.T @ (eye + d * ((P - eye) @ N) / (d @ N) - P)
            out += [X + q[0], Y - q[1]]
        return self.part(n, outline=out, z=Z, pose=[X, Y, Z, 0, b, c], inset=inset, **{'seen': pts, **p})

    def mirror(self, lid, size=.84, color='#bcc7cc', seat=0):
        """The glass inside a lid."""
        p = next(q for q in self.parts if q['n'] == lid); o = np.array(p['outline']).reshape(-1, 2); m = o.mean(0)
        self.parts.append({'n': 'mirror', 'outline': list(((o - m) * size + m).ravel()), 'z': p['z'] - p['deep'] + 1, 'deep': 1.8, 'edge': [0, .4], 'pose': p['pose'], 'side': color, 'gloss': .5})

    def flat(self, quad, w, h):
        """A side of a box (top left, top right, foot right, foot left in the photo), laid flat."""
        a, b = [], []
        for (x, y), (u, v) in zip(quad, [(0, 0), (w, 0), (w, h), (0, h)]):
            a += [[u, v, 1, 0, 0, 0, -x * u, -x * v], [0, 0, 0, u, v, 1, -y * u, -y * v]]; b += [x, y]
        q = near(self.a[..., :3], nd.binary_erosion(self.a[..., 3] > 235, iterations=2)).astype(np.uint8)
        return np.asarray(Image.fromarray(q).transform((w, h), Image.PERSPECTIVE, np.linalg.solve(np.array(a, float), b), Image.BICUBIC)).astype(np.float32)

    def carton(self, n, box, deep, walls, text=(), clean=None, z=0, edge=(1, 1), back=None, pose=None, **p):
        """`walls`: front, l, r, t, f, b: a quad in the photo or a finished picture."""
        l, t, r, b = box; W, H = r - l, b - t; dims = {'l': (deep, H), 'r': (deep, H), 't': (W, deep), 'f': (W, deep)}
        img = {k: v if isinstance(v, np.ndarray) else self.flat(v, *[int(round(q)) for q in dims.get(k, (W, H))]) for k, v in walls.items()}
        front = img.pop('front')
        q = {'n': n, 'box': [*box, p.pop('round', 1)], 'deep': deep, 'z': z, 'edge': list(edge), 'own': True, 'pic': self.crop(n, front, l, t, W, H), **p}
        if back is None:
            img['b'] = self.bare(front, text, clean, 0, 0) if len(text) else front
        if pose: q['pose'] = pose
        q['walls'] = {k: self.crop(n + k, v, 0, 0) for k, v in img.items()}
        q['side'] = p.get('side', '#%02x%02x%02x' % tuple(int(v) for v in np.median(front.reshape(-1, 3), 0)))
        if back: q['back'] = back
        self.parts.append(q); return q

    def stand(self, names, foot, floor, z, eye=2.75):
        """Moves parts, with their pictures, to stand on the floor at `z`: smaller as they come nearer, so they look as large as in the photo."""
        k = 1 - z / (eye * max(self.h, self.w * .9)); cx = self.w / 2
        X, Y = lambda x: cx + (x - cx) * k, lambda y: floor + (y - foot) * k
        for p in self.parts:
            if p['n'] not in names: continue
            if 'rows' in p: p['rows'] = [(Y(q[0]), X(q[1]), X(q[2]), *q[3:]) for q in p['rows']]
            if 'outline' in p: p['outline'] = [(Y if i % 2 else X)(v) for i, v in enumerate(p['outline'])]
            if 'box' in p: l, t, r, b, q = p['box']; p['box'] = [X(l), Y(t), X(r), Y(b), q * k]
            if 'deep' in p: p['deep'] *= k
            if 'cord' in p: p['cord'] = [(X, Y, lambda v: v * k + z)[i % 3](v) for i, v in enumerate(p['cord'])]; p['thick'] = [v * k for v in p['thick']]
            if 'pose' in p: a = p['pose']; p['pose'] = [X(a[0]), Y(a[1]), a[2] * k + z, *a[3:]]
            p['z'] = p.get('z', 0) * k + z
            for q in {p.get('pic'), p.get('clean')} - {None}: i, x, y, w, h = self.rects[q]; self.rects[q] = (i, X(x), Y(y), w * k, h * k)

    def mask(self, p, grow=0):
        m = Image.new('L', (self.w * 2, self.h * 2)); d = ImageDraw.Draw(m)
        if p.get('seen') or p['n'] in self.seen: pts = p.get('seen') or self.seen[p['n']]
        elif p.get('rows'):
            r = p['rows']; pts = [(q[1], q[0]) for q in r] + [(q[2], q[0]) for q in r[::-1]]
        elif p.get('cord'):
            c = p['cord']; pts = None; w = p['thick'][0]
            for i in range(0, len(c) - 3, 3): d.line([c[i] * 2, c[i + 1] * 2, c[i + 3] * 2, c[i + 4] * 2], 255, int(w * 4))
            for i in range(0, len(c), 3): d.ellipse([(c[i] - w) * 2, (c[i + 1] - w) * 2, (c[i] + w) * 2, (c[i + 1] + w) * 2], 255)
        elif p.get('box'):
            l, t, r, b, q = p['box']; d.rounded_rectangle([l * 2, t * 2, r * 2, b * 2], q * 2, fill=255); pts = None
        else: pts = list(zip(p['outline'][::2], p['outline'][1::2]))
        if pts: d.polygon([(x * 2, y * 2) for x, y in pts], fill=255)
        m = np.asarray(m.resize((self.w, self.h), Image.BOX)) > 127
        return nd.binary_dilation(m, iterations=grow) if grow else m

    def bare(self, img, text, clean, x0, y0):
        """The picture without its lettering."""
        c = img.astype(np.float32).copy()
        for q in (text or [(x0, y0, x0 + img.shape[1], y0 + img.shape[0])]):
            l, u, r, d = max(0, int(q[0]) - x0), max(0, int(q[1]) - y0), int(q[2]) - x0, int(q[3]) - y0
            how, z = q[4] if len(q) > 4 else clean, c[u:d, l:r]
            if how and how in 'LR': z[:] = np.median(c[u:d, l - 6:l - 1] if how == 'L' else c[u:d, r + 1:r + 6], 1)[:, None]
            elif how == 'm': z[:] = c[u:d, ::-1][:, l:r]
            elif how == 'v': z[:] = np.median(z, 0)[None]
            elif how == 'd':
                a, b, w = np.median(c[max(0, u - 7):max(1, u - 1), l:r], 0), np.median(c[d + 1:d + 7, l:r], 0), np.linspace(0, 1, len(z))[:, None, None]
                z[:] = a * (1 - w) + b * w
            else:
                k = np.ones(c.shape[:2], bool); k[u:d, l:r] = False
                c = across(c, k, 1) if how == 'h' else smooth(c, k)
        return c

    def part(self, n, pic=True, text=(), clean=None, under=(), fill='near', inset=2, wipe=(), mirror=(), over=None, flip=None, lean=None, **p):
        """`text`: boxes of lettering; `clean`: 'v' when every column is one colour, else how the lettering is filled.
        `under`: names of parts that stand before it. `wipe`: boxes that are filled in for good; `mirror`: boxes that take the other half's picture."""
        p = {'n': n, **p}
        keep, pad = self.a, 0
        if lean:
            # Stood upright to take its picture: middle, and how far its top leans to the right, in degrees.
            cx, cy, deg = lean; pad = 260
            big = np.zeros((self.h + 2 * pad, self.w + 2 * pad, 4), np.uint8); big[pad:-pad, pad:-pad] = np.clip(self.a, 0, 255)
            self.a = np.asarray(Image.fromarray(big).rotate(deg, Image.BICUBIC, center=(cx + pad, cy + pad))).astype(np.float32)
            self.h, self.w = self.a.shape[:2]
            p['rows'] = [(y + pad, l + pad, r + pad, *q) for y, l, r, *q in p['rows']]
            text = [(q[0] + pad, q[1] + pad, q[2] + pad, q[3] + pad, *q[4:]) for q in text]; wipe = [tuple(v + pad for v in q) for q in wipe]
        if pic:
            m = self.mask(p)
            whole = self.a
            if over:
                k = self.a[..., 3:] / 255
                self.a = np.dstack([self.a[..., :3] * k + np.array([int(over[i:i + 2], 16) for i in (1, 3, 5)]) * (1 - k), np.full(self.a.shape[:2], 255.)])
            good = (nd.binary_erosion(m, iterations=inset, border_value=0) if inset else m) & (self.a[..., 3] > 235)
            for u in under: good &= ~self.mask(next(q for q in self.parts if q['n'] == u), 3)
            for x0, y0, x1, y1 in wipe: good[int(y0):int(y1), int(x0):int(x1)] = False
            ys, xs = np.where(m); x0, y0, x1, y1 = max(0, xs.min() - 1), max(0, ys.min() - 1), xs.max() + 2, ys.max() + 2
            s = np.s_[y0:y1, x0:x1]
            a, k = self.a[s][..., :3], good[s]
            self.a = whole
            img = {'near': near, 'smooth': smooth, 'v': lambda a, k: across(a, k, 0), 'h': lambda a, k: across(a, k, 1)}[fill](a, k)
            y1, x1 = y0 + img.shape[0], x0 + img.shape[1]
            if flip:
                # Hidden: what the other half shows, up and down, then across.
                fx, fy = flip; k = k.copy()
                X = np.clip(np.round(2 * fx - np.arange(x0, x1)).astype(int) - x0, 0, x1 - x0 - 1); Y = np.clip(np.round(2 * fy - np.arange(y0, y1)).astype(int) - y0, 0, y1 - y0 - 1)
                for back, ok in ((img[Y], k[Y]), (img[:, X], k[:, X]), (img[Y][:, X], k[Y][:, X])):
                    img = np.where((~k & ok)[..., None], back, img); k |= ok
            for l, u, r, d in mirror:
                q = np.s_[u - y0:d - y0, l - x0:r - x0]; w = np.clip(np.arange(img[q].shape[1]) / 34, 0, 1)[None, :, None]
                img = img.astype(np.float32); img[q] = img[q] * (1 - w) + img[:, ::-1][q] * w
            p['pic'] = self.crop(n, img, x0, y0)
            if len(text) or clean:
                c = self.bare(img, text, clean, x0, y0)
                p['clean'] = self.crop(n + "'", c, x0, y0)
        if p.get('seen'): self.seen[n] = p['seen']
        p.pop('seen', None)
        if lean:
            self.a = keep; self.h, self.w = keep.shape[:2]
            p['rows'] = [(y - pad, l - pad, r - pad, *q) for y, l, r, *q in p['rows']]
            for q in {p.get('pic'), p.get('clean')} - {None}: i, x, y, w, h = self.rects[q]; self.rects[q] = (i, x - pad, y - pad, w, h)
            p.update(pose=[cx, cy, p.get('z', 0), 0, 0, -np.radians(deg)], own=True)
        self.parts.append(p)
        return p

    def save(self):
        used = {q for p in self.parts for q in [p.get('pic'), p.get('clean'), *(p.get('walls') or {}).values()] if q}
        rects = sorted(((n, *r) for n, r in self.rects.items() if n in used), key=lambda r: -r[1].shape[0])
        width = max(max(r[1].shape[1] for r in rects) + 4, int(np.sqrt(sum((r[1].shape[0] + 4) * (r[1].shape[1] + 4) for r in rects)) * 1.1))
        x = y = row = 0; at = {}
        for n, img, px, py, pw, ph in rects:
            h, w = img.shape[:2]
            if x + w + 4 > width: x, y, row = 0, y + row, 0
            at[n] = (x + 2, y + 2, w, h, px, py, pw, ph); x += w + 4; row = max(row, h + 4)
        width = max(a[0] + a[2] + 2 for a in at.values()); height = y + row
        sheet = np.zeros((height, width, 3), np.uint8)
        for n, img, *_ in rects:
            X, Y, w, h = at[n][:4]; sheet[Y - 2:Y + h + 2, X - 2:X + w + 2] = np.pad(img, ((2, 2), (2, 2), (0, 0)), 'edge')
        iid = self.e['id']; keys = {n: f'{i:x}' for i, n in enumerate(at)}
        Image.fromarray(sheet).save(OUT + iid + '.skin.webp', quality=self.o.pop('q', 90), method=6)
        flat = lambda v: round(v, 3) if isinstance(v, (float, np.floating)) else int(v) if isinstance(v, np.integer) else [flat(x) for x in v] if isinstance(v, (list, tuple)) else {k: flat(x) for k, x in v.items()} if isinstance(v, dict) else v
        parts = [flat({**p, **({k: keys[p[k]] for k in ('pic', 'clean') if p.get(k)}), **({'walls': {k: keys[v] for k, v in p['walls'].items()}} if p.get('walls') else {})}) for p in self.parts]
        item = {'v': 1, 'id': iid, 'title': self.e['title'], 'category': 'makeup', 'brand': self.brand, 'skin': {'file': iid + '.skin.webp', 'width': width, 'height': height},
                'parted': {'size': [self.w, self.h], 'pics': {keys[n]: [int(v) if v == int(v) else round(float(v), 1) for v in a] for n, a in at.items()}, 'parts': parts, **self.o}}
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
