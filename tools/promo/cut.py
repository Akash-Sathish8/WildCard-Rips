#!/usr/bin/env python3
"""Cuts the promo videos from the takes shot with shoot.sh.

    python3 tools/promo/cut.py            # writes tools/promo/out/final/*.mp4

Vertical 1080x1920 at 60 fps. Two framings: "phone" (the screen floating on a dark stage
with a caption above it) for the app's ordinary screens, and "full" (the picture run to the
edges, cropped around the vault) for the opening itself. Cuts are placed from each take's
own beats (the flash, the reveal, the value landing), not from fixed times, so a reshoot
drops straight in. Every sound is the app's own, laid back under the picture by score.py,
over a quiet pad in the same key.
"""
import os
import subprocess
import sys
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(__file__))
from score import SR, Take, sound  # noqa: E402

W, H, FPS = 1080, 1920, 60
HERE = os.path.dirname(os.path.abspath(__file__))
TAKES = os.environ.get("PROMO_TAKES", os.path.join(HERE, "out", "takes"))
WORK = os.path.join(HERE, "out", "work")
FINAL = os.path.join(HERE, "out", "final")
# The logo for every title and end card (the user's export: the tilted card on its own
# dark-green glow).
LOGO = os.path.join(HERE, "assets", "logo.png")
SERIF = "/System/Library/Fonts/NewYork.ttf"
SANS = "/System/Library/Fonts/SFNS.ttf"
LEGAL = "Demo footage. Results vary. 18+."

# The phone on the stage. The recording is 1206x2622.
PHONE_H = 1540
PHONE_W = 708
PHONE_X = (W - PHONE_W) // 2
PHONE_Y = 300
PHONE_R = 96
# Where the standalone opening's vault sits on the screen, as a fraction of its height.
VAULT_Y = 0.4725


def font(path, size, weight=None):
    f = ImageFont.truetype(path, size)
    if weight:
        try:
            f.set_variation_by_name(weight)
        except Exception:
            pass
    return f


def centered(draw, y, text, f, fill):
    box = draw.textbbox((0, 0), text, font=f)
    draw.text(((W - (box[2] - box[0])) / 2 - box[0], y), text, font=f, fill=fill)


def backdrop():
    """The stage the phone floats on: near-black, a breath of the brand's green at the top."""
    yy, xx = np.mgrid[0:H, 0:W]
    r = np.sqrt(((xx - W / 2) / W) ** 2 + ((yy - H * 0.3) / H) ** 2)
    k = np.clip(1 - r / 0.75, 0, 1) ** 1.6
    img = np.stack([3 + 14 * k, 5 + 46 * k, 4 + 28 * k], axis=-1)
    # A grain of noise, so the gradient doesn't break into bands once it's compressed.
    img += np.random.default_rng(1).normal(0, 1.3, img.shape)
    path = os.path.join(WORK, "backdrop.png")
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path)
    return path


def phone_mask():
    mask = Image.new("L", (PHONE_W, PHONE_H), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, PHONE_W - 1, PHONE_H - 1], PHONE_R, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(1.2))
    path = os.path.join(WORK, "mask.png")
    mask.save(path)
    return path


def overlay(name, caption=None, sub=None, phone=False):
    """Captions, the phone's edge, and the small print: one transparent layer per segment."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if caption and not phone:
        # A soft shade behind the words where they sit over the picture.
        shade = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shade)
        for y in range(0, 420):
            sd.line([(0, y), (W, y)], fill=(0, 0, 0, int(150 * (1 - y / 420) ** 1.5)))
        img = Image.alpha_composite(img, shade)
        d = ImageDraw.Draw(img)
    if caption:
        top = 96 if phone else 150
        centered(d, top, caption, font(SERIF, 76, "Medium"), (245, 245, 244, 255))
        if sub:
            centered(d, top + 104, sub, font(SANS, 34, "Regular"), (200, 204, 201, 235))
    centered(d, H - 56, LEGAL, font(SANS, 24, "Regular"), (255, 255, 255, 105))
    path = os.path.join(WORK, f"overlay-{name}.png")
    img.save(path)
    return path


class Card:
    """A title or end card: the logo, the name, one line, and any small print."""

    def __init__(self, name, title, line, small=()):
        self.name, self.title, self.line, self.small = name, title, line, small


def card(name, title, line, small=()):
    return Card(name, title, line, small)


def ease_out(x):
    """cubic-bezier(0.23, 1, 0.32, 1), the app's own entrance curve."""
    x = min(max(x, 0.0), 1.0)
    lo, hi = 0.0, 1.0
    for _ in range(40):
        u = (lo + hi) / 2
        bx = 3 * (1 - u) ** 2 * u * 0.23 + 3 * (1 - u) * u * u * 0.32 + u ** 3
        lo, hi = (u, hi) if bx < x else (lo, u)
    u = (lo + hi) / 2
    return 3 * (1 - u) ** 2 * u * 1 + 3 * (1 - u) * u * u * 1 + u ** 3


# Where the logo sits on a card, and how large: 600 px wide at 1.2x.
LOGO_SCALE = 1.2
LOGO_CX, LOGO_CY = W / 2, 700


class LogoStage:
    """The logo's own background, fitted (a radial gradient, under half a level off) and run
    out to the full frame, and the logo as light on top of it: its difference from that
    gradient. The difference fades to nothing at the logo's edges, so the logo can rise,
    scale and fade over the extended background without ever showing a seam."""

    def __init__(self):
        import cv2  # noqa: F401  (checked here so a missing install fails before any work)
        from scipy.optimize import least_squares
        logo = np.asarray(Image.open(LOGO).convert("RGB")).astype(np.float32)
        h, w = logo.shape[:2]
        yy, xx = np.mgrid[0:h, 0:w]
        # Fit on everything outside the card and its glow.
        out = ~((xx > w * 0.18) & (xx < w * 0.85) & (yy > h * 0.1) & (yy < h * 0.91))
        X, Y, C = xx[out], yy[out], logo[out]
        p0 = [w / 2, h / 2, w, h] + [30, -20, 5] * 3
        self.p = least_squares(lambda p: (self._bg(p, X, Y) - C).ravel(), p0).x
        diff = logo - self._bg(self.p, xx, yy)
        # Feather the square's edge, where the difference is already ~0.
        edge = np.minimum.reduce([xx, yy, w - 1 - xx, h - 1 - yy]).astype(np.float32)
        self.diff = diff * np.clip(edge / 40, 0, 1)[..., None]
        self.size = (w, h)
        # The background on the card frame: the same gradient, scaled and placed with the logo.
        fy, fx = np.mgrid[0:H, 0:W].astype(np.float32)
        lx = (fx - LOGO_CX) / LOGO_SCALE + w / 2
        ly = (fy - LOGO_CY) / LOGO_SCALE + h / 2
        bg = self._bg(self.p, lx, ly)
        bg += np.random.default_rng(2).normal(0, 1.1, bg.shape)  # grain against banding
        self.bg = bg.astype(np.float32)

    @staticmethod
    def _bg(p, X, Y):
        cx, cy, sx, sy = p[:4]
        r = np.sqrt(((X - cx) / sx) ** 2 + ((Y - cy) / sy) ** 2)
        chans = []
        for ch in range(3):
            c0, c1, c2 = p[4 + 3 * ch:7 + 3 * ch]
            # Hold the darkest value past the curve's minimum, so the far corners don't lift.
            rr = np.minimum(r, -c1 / (2 * c2)) if c2 > 0 else r
            chans.append(c0 + c1 * rr + c2 * rr * rr)
        return np.stack(chans, -1)

    def logo_layer(self, scale, dy, rot):
        """The logo's light, placed on the frame at this scale, rise and turn."""
        import cv2
        w, h = self.size
        k = LOGO_SCALE * scale
        m = cv2.getRotationMatrix2D((w / 2, h / 2), rot, k)
        m[0, 2] += LOGO_CX - w / 2
        m[1, 2] += LOGO_CY + dy - h / 2
        return cv2.warpAffine(self.diff, m, (W, H), flags=cv2.INTER_LANCZOS4, borderValue=(0, 0, 0))


_STAGE = None


def stage():
    global _STAGE
    if _STAGE is None:
        _STAGE = LogoStage()
    return _STAGE


def text_layer(c):
    """The card's words, on their own transparent layer, as (title+line, small print)."""
    words = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(words)
    centered(d, 1120, c.title, font(SERIF, 132, "Semibold"), (245, 245, 244, 255))
    centered(d, 1300, c.line, font(SANS, 46, "Regular"), (206, 210, 207, 255))
    small = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(small)
    y = H - 56 - 44 * (len(c.small) - 1)
    for text in c.small:
        centered(d, y, text, font(SANS, 26, "Regular"), (255, 255, 255, 120))
        y += 44
    split = 1240  # title above, line below: they come in one after the other
    a = np.asarray(words).astype(np.float32) / 255
    title, line = a.copy(), a.copy()
    title[split:] = 0
    line[:split] = 0
    return title, line, np.asarray(small).astype(np.float32) / 255


def render_card(c, seconds, out, fade_out=False):
    """The card as motion: the logo rises out of its own glow while it scales up and settles
    its turn, a light runs along its rim, the words follow, and the camera keeps creeping in."""
    import cv2
    st = stage()
    title, line, small = text_layer(c)
    w, h = st.size
    # The sweep runs across the logo along the card's long diagonal.
    fy, fx = np.mgrid[0:H, 0:W].astype(np.float32)
    along = ((fx - LOGO_CX) * 0.6 + (fy - LOGO_CY) * 0.8) / (LOGO_SCALE * w * 0.62)
    frames = int(round(seconds * FPS))
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                             "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv",
                             "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
                             *ENCODE, out], stdin=subprocess.PIPE)
    for i in range(frames):
        t = i / FPS
        e = ease_out(t / 0.9)
        light = st.logo_layer(0.9 + 0.1 * e, 46 * (1 - e), -4 * (1 - e))
        frame = st.bg + light * min(1, t / 0.55)
        # The glint: a soft band that brightens only what already glows.
        pos = -1.3 + 2.6 * ease_out((t - 0.45) / 1.1)
        if 0.45 < t < 1.6:
            band = np.exp(-((along - pos) / 0.11) ** 2)[..., None]
            frame += np.maximum(light, 0) * band * 1.4
        for layer, start, rise in ((title, 0.3, 18), (line, 0.45, 14)):
            k = ease_out((t - start) / 0.6)
            if k <= 0:
                continue
            shift = int(round(rise * (1 - k)))
            lay = np.roll(layer, shift, axis=0) if shift else layer
            alpha = lay[..., 3:4] * k
            frame = frame * (1 - alpha) + lay[..., :3] * 255 * alpha
        # The camera's slow push.
        zoom = 1 + 0.035 * t / max(seconds, 1)
        m = cv2.getRotationMatrix2D((W / 2, LOGO_CY), 0, zoom)
        frame = cv2.warpAffine(np.clip(frame, 0, 255).astype(np.float32), m, (W, H), flags=cv2.INTER_LINEAR,
                               borderMode=cv2.BORDER_REFLECT)
        # The small print stays put while the camera moves.
        k = ease_out((t - 0.6) / 0.6)
        if k > 0:
            alpha = small[..., 3:4] * k
            frame = frame * (1 - alpha) + small[..., :3] * 255 * alpha
        if fade_out and t > seconds - 0.6:
            frame *= max(0, (seconds - t) / 0.6)
        proc.stdin.write(np.clip(frame, 0, 255).astype(np.uint8).tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit(f"card render failed: {c.name}")


def run(args):
    proc = subprocess.run(args, capture_output=True, text=True)
    if proc.returncode != 0:
        sys.exit(proc.stderr[-3000:])


ENCODE = ["-r", str(FPS), "-c:v", "libx264", "-crf", "15", "-preset", "medium", "-pix_fmt", "yuv420p", "-an"]


class Edit:
    """One video: segments in order, each a slice of a take or a card."""

    def __init__(self, name):
        self.name = name
        self.segments = []   # (path, seconds, take or None, t_in)
        self.accents = []    # (output time, sound name, volume)
        self.n = 0

    @property
    def length(self):
        return sum(s[1] for s in self.segments)

    def _path(self):
        self.n += 1
        return os.path.join(WORK, f"{self.name}-{self.n:02d}.mp4")

    def phone(self, take, t_in, t_out, caption=None, sub=None, push=0.03):
        """A screen floating on the stage, caption above."""
        out, dur = self._path(), t_out - t_in
        over = overlay(f"{self.name}-{self.n:02d}", caption, sub, phone=True)
        # The phone drifts toward the camera over the shot, so even a still screen moves. The
        # zoom is sub-pixel (perspective, per frame): resizing the phone itself only moves in
        # whole-pixel steps, and a slow push turns into a visible creep.
        cx, cy = W / 2, PHONE_Y + PHONE_H / 2
        g = f"(1+{push}*in/{FPS}/{dur:.3f})"
        zoom = (f"perspective=x0='{cx}-{cx}/{g}':y0='{cy}-{cy}/{g}':x1='{cx}+({W}-{cx})/{g}':y1='{cy}-{cy}/{g}':"
                f"x2='{cx}-{cx}/{g}':y2='{cy}+({H}-{cy})/{g}':x3='{cx}+({W}-{cx})/{g}':y3='{cy}+({H}-{cy})/{g}':"
                f"interpolation=cubic:eval=frame")
        graph = (f"[0:v]fps={FPS},tpad=stop_mode=clone:stop_duration=30,scale={PHONE_W}:{PHONE_H}:flags=lanczos,format=rgba[v];"
                 f"[2:v]format=gray[m];[v][m]alphamerge[p];"
                 f"[1:v][p]overlay=x={PHONE_X}:y={PHONE_Y},{zoom}[b];[b][3:v]overlay=0:0,format=yuv420p[o]")
        run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t_in:.3f}", "-i", take.video, "-loop", "1", "-framerate", str(FPS), "-i", backdrop(),
             "-loop", "1", "-framerate", str(FPS), "-i", phone_mask(), "-loop", "1", "-framerate", str(FPS), "-i", over, "-filter_complex", graph, "-map", "[o]",
             "-t", f"{dur:.3f}", *ENCODE, out])
        self.segments.append((out, dur, take, t_in))

    def full(self, take, t_in, t_out, caption=None, sub=None, zoom=1.0):
        """The picture run to the edges, cropped around the vault."""
        out, dur = self._path(), t_out - t_in
        over = overlay(f"{self.name}-{self.n:02d}", caption, sub)
        w = int(W * zoom) // 2 * 2
        h = int(w * 2622 / 1206) // 2 * 2
        y = max(0, min(h - H, int(VAULT_Y * h - H * 0.45)))
        graph = (f"[0:v]fps={FPS},tpad=stop_mode=clone:stop_duration=30,scale={w}:{h}:flags=lanczos,"
                 f"crop={W}:{H}:{(w - W) // 2}:{y}[v];[v][1:v]overlay=0:0,format=yuv420p[o]")
        run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t_in:.3f}", "-i", take.video, "-loop", "1", "-framerate", str(FPS), "-i", over,
             "-filter_complex", graph, "-map", "[o]", "-t", f"{dur:.3f}", *ENCODE, out])
        self.segments.append((out, dur, take, t_in))

    def card(self, c, seconds, fade_out=False, accent=None):
        out = self._path()
        render_card(c, seconds, out, fade_out)
        if accent:
            # On the glint.
            self.accents.append((self.length + 0.5, accent, 0.5))
        self.segments.append((out, seconds, None, 0))

    def audio(self):
        n = int(SR * self.length)
        mix = np.zeros(n + SR)
        edge = int(SR * 0.012)
        cursor = 0.0
        for _, dur, take, t_in in self.segments:
            if take is not None and take.cues:
                track = _soundtrack(take)
                a, b = int(SR * t_in), int(SR * (t_in + dur))
                piece = track[a:b].copy()
                if len(piece) > 2 * edge:
                    piece[:edge] *= np.linspace(0, 1, edge)
                    # Let what's ringing ring on past the cut instead of chopping it.
                    tail = track[b:b + int(SR * 0.6)] * np.linspace(1, 0, len(track[b:b + int(SR * 0.6)])) ** 2
                    piece = np.concatenate([piece, tail])
                i = int(SR * cursor)
                m = min(len(piece), len(mix) - i)
                mix[i:i + m] += piece[:m]
            cursor += dur
        for at, name, vol in self.accents:
            x = sound(name) * vol
            i = int(SR * at)
            m = min(len(x), len(mix) - i)
            mix[i:i + m] += x[:m]
        mix = mix[:n] + _pad(n) * 0.5
        mix[-int(SR * 0.5):] *= np.linspace(1, 0, int(SR * 0.5))
        mix = np.tanh(mix * 1.15)
        return mix / np.max(np.abs(mix)) * 0.9

    def write(self):
        os.makedirs(FINAL, exist_ok=True)
        listing = os.path.join(WORK, f"{self.name}.txt")
        with open(listing, "w") as f:
            for path, _, _, _ in self.segments:
                f.write(f"file '{path}'\n")
        wav = os.path.join(WORK, f"{self.name}.wav")
        pcm = (self.audio() * 32767).astype("<i2")
        with wave.open(wav, "wb") as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(SR)
            f.writeframes(pcm.tobytes())
        out = os.path.join(FINAL, f"wildcard-{self.name}.mp4")
        run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", listing, "-i", wav, "-c:v", "copy",
             "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-shortest", "-movflags", "+faststart", out])
        print(f"{out}  {self.length:.1f}s")


_tracks = {}


def _soundtrack(take):
    if take.video not in _tracks:
        _tracks[take.video] = take.audio()
    return _tracks[take.video]


def _pad(n):
    """A quiet bed in E, the key every sound in the app is tuned to: it holds the cuts together."""
    t = np.arange(n) / SR
    x = np.zeros(n)
    rng = np.random.default_rng(3)
    for freq, amp in [(82.41, 0.5), (123.47, 0.35), (164.81, 0.4), (207.65, 0.22), (246.94, 0.25), (369.99, 0.1)]:
        swell = 0.6 + 0.4 * np.sin(2 * np.pi * rng.uniform(0.05, 0.11) * t + rng.uniform(0, 6.28))
        for cents in (-6, 6):
            f = freq * 2 ** (cents / 1200)
            x += amp * swell * (np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t + 1.0))
    x *= np.minimum(1, t / 1.2)
    return x / np.max(np.abs(x)) * 0.22


def take(name):
    path = os.path.join(TAKES, f"{name}.mp4")
    if not os.path.exists(path):
        sys.exit(f"missing take: {path} (shoot it with tools/promo/shoot.sh)")
    return Take(path)


def main():
    os.makedirs(WORK, exist_ok=True)
    shelf, detail, collection = take("shelf-him"), take("detail"), take("collection")
    ace, sold, kept = take("open-ace"), take("rip-ace-sold"), take("rip-jack-kept")
    jack, her, rouge = take("open-jack"), take("open-her-jack"), take("open-br540")

    end = card("end", "WildCard", "Rip the vault.", ("18+. Availability varies by state.", "Demo footage. Results vary."))
    count, sell = sold.at("count"), sold.at("land-win", -1)
    keep = kept.at("land-even", -1)

    # 1. The whole story, in half a minute.
    e = Edit("the-rip")
    e.card(card("title", "WildCard", "Rip a vault. Pull a bottle."), 2.4, accent="reveal2")
    e.phone(shelf, shelf.length - 2.9, shelf.length - 0.3, "Pick a pack.", "From $15.")
    e.phone(detail, detail.length - 0.4, detail.length + 2.1, "See what's inside.", "Every bottle and its odds, listed.")
    e.full(ace, ace.at("mine1") - 0.45, ace.at("mine1") + 1.8, "Arm the vault.")
    e.full(ace, ace.flash - 1.6, ace.at("reveal") + 2.0)
    e.phone(sold, count - 0.55, sell + 1.9, "Sell it back.", "Full value, straight to your balance.")
    e.phone(kept, keep - 1.3, keep + 1.7, "Or keep it.", "Insured. Sell or ship any time.")
    e.phone(collection, collection.length - 0.3, collection.length + 2.2, "Build your collection.", push=0.05)
    e.card(end, 3.2, fade_out=True, accent="reveal3")
    e.write()

    # 2. Big pulls, back to back.
    e = Edit("big-pulls")
    e.card(card("pulls", "Big pulls.", "Four vaults. Four bottles."), 1.8, accent="reveal2")
    for t, price, value, start in [
        (jack, "$25", "$230.99", jack.flash - 0.9),
        (her, "$25", "$259.99", her.at("tier1") - 0.45),
        (rouge, "$100", "$636.99", rouge.at("tier1") - 0.45),
        (ace, "$500", "$2,800", ace.flash - 1.6),
    ]:
        reveal = t.at("reveal")
        e.full(t, start, reveal, f"A {price} pack.")
        e.full(t, reveal, reveal + 1.8, value, f"From a {price} pack.")
    e.phone(sold, count - 0.4, sell + 1.7, "Sell it back.", "Or keep it. Your call.")
    e.card(end, 3.0, fade_out=True, accent="reveal3")
    e.write()

    # 3. Fifteen seconds: the blast first.
    e = Edit("teaser")
    e.full(ace, ace.flash - 1.6, ace.flash + 0.9, "What's in the vault?")
    e.full(ace, ace.flash + 0.9, ace.at("reveal") + 1.9)
    e.phone(sold, count - 0.4, sell + 1.5, "Sell it back.", "Or keep it. Your call.")
    e.card(end, 2.8, fade_out=True, accent="reveal3")
    e.write()


if __name__ == "__main__":
    main()
