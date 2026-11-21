#!/usr/bin/env python3
"""Quality gates for the vault's sound, because nobody on the team has judged it by ear yet.

    python3 tools/sounds/check.py <dir of rendered openings> [--png]

Renders come from the app's own audio graph (OfflineAudioContext; see the render script in the
hand-off notes), so this measures what a user hears, minus their speaker. Per opening:

    loudness    integrated LUFS, ITU-R BS.1770-4 (K-weighting, 400 ms blocks, -70 / -10 LU gates)
    true peak   dBTP, 4x oversampled
    clipping    samples at full scale
    silence     an opening that's quiet for its first beats means a stem never loaded
    balance     share of energy below 120 Hz, 120 Hz-6 kHz, above 6 kHz

And for the loops (room, riser): the jump at the seam against a typical sample-to-sample step.

Gates (mobile-friendly, effects-heavy content): -20 <= LUFS <= -12, true peak <= -1 dBTP, no
clipped samples, every opening within 3 LU of the others, low band under 60%, loop seams
no bigger than 4x a typical step. Exit code 1 if any gate fails.
"""
import glob
import os
import sys
import wave

import numpy as np
from scipy import signal

HERE = os.path.dirname(__file__)
IOS_SOUNDS = os.path.join(HERE, "..", "..", "apps", "ios", "Rip", "Resources", "Sounds")


def read_wav(path):
    with wave.open(path, "rb") as f:
        sr, ch, n = f.getframerate(), f.getnchannels(), f.getnframes()
        x = np.frombuffer(f.readframes(n), dtype="<i2").astype(np.float64) / 32768
    return sr, x.reshape(-1, ch)


def k_weight(x, sr):
    """BS.1770 pre-filter (high shelf) and RLB high-pass, as biquads at this sample rate."""
    # Coefficients from BS.1770-4, recomputed for sr (the standard lists them at 48 kHz).
    f0, g, q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    k = np.tan(np.pi * f0 / sr)
    vh, vb = 10 ** (g / 20), 10 ** (g / 20) ** 0.4996667741545416
    a0 = 1 + k / q + k * k
    b1 = [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0]
    a1 = [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
    f0, q = 38.13547087602444, 0.5003270373238773
    k = np.tan(np.pi * f0 / sr)
    a0 = 1 + k / q + k * k
    b2 = [1, -2, 1]
    a2 = [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x, axis=0), axis=0)


def lufs(x, sr):
    y = k_weight(x, sr)
    block, step = int(0.4 * sr), int(0.1 * sr)
    powers = []
    for s in range(0, len(y) - block + 1, step):
        powers.append(np.sum(np.mean(y[s:s + block] ** 2, axis=0)))
    powers = np.array(powers)
    if len(powers) == 0:
        return -np.inf
    loud = -0.691 + 10 * np.log10(np.maximum(powers, 1e-20))
    gated = powers[loud > -70]
    if len(gated) == 0:
        return -np.inf
    rel = -0.691 + 10 * np.log10(np.mean(gated)) - 10
    gated = powers[(loud > -70) & (loud > rel)]
    return -0.691 + 10 * np.log10(np.mean(gated))


def true_peak(x):
    up = signal.resample_poly(x, 4, 1, axis=0)
    return 20 * np.log10(max(np.max(np.abs(up)), 1e-12))


def balance(x, sr):
    mono = x.mean(axis=1)
    f, p = signal.welch(mono, sr, nperseg=4096)
    total = p.sum() or 1
    return p[f < 120].sum() / total, p[(f >= 120) & (f < 6000)].sum() / total, p[f >= 6000].sum() / total


def seam(path):
    sr, x = read_wav(path)
    m = x[:, 0]
    jump = abs(m[0] - m[-1])
    typical = np.median(np.abs(np.diff(m))) + 1e-9
    return jump / typical


def spectrogram(x, sr, path, title):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    mono = x.mean(axis=1)
    fig, ax = plt.subplots(figsize=(10, 3), dpi=110)
    ax.specgram(mono, NFFT=2048, Fs=sr, noverlap=1536, cmap="magma", vmin=-120)
    ax.set_ylim(20, 16000)
    ax.set_yscale("log")
    ax.set_title(title)
    ax.set_xlabel("s")
    ax.set_ylabel("Hz")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def main():
    folder = sys.argv[1]
    png = "--png" in sys.argv
    fails = []
    rows = []
    for path in sorted(glob.glob(os.path.join(folder, "opening-*.wav"))):
        sr, x = read_wav(path)
        name = os.path.basename(path)[:-4]
        L = lufs(x, sr)
        tp = true_peak(x)
        clipped = int(np.sum(np.abs(x) >= 0.9999))
        first = np.max(np.abs(x[: int(sr * 1.2)]))  # the first mine lands at 0.79 s
        lo, mid, hi = balance(x, sr)
        rows.append((name, L, tp, clipped, first, lo, mid, hi))
        if not -20 <= L <= -12:
            fails.append(f"{name}: loudness {L:.1f} LUFS outside -20…-12")
        if tp > -1:
            fails.append(f"{name}: true peak {tp:.2f} dBTP above -1")
        if clipped:
            fails.append(f"{name}: {clipped} clipped samples")
        if first < 0.01:
            fails.append(f"{name}: silent through the first mine (a stem didn't load?)")
        if lo > 0.6:
            fails.append(f"{name}: {lo:.0%} of energy below 120 Hz (muddy on phone speakers, lost on most)")
        if png:
            spectrogram(x, sr, path[:-4] + ".png", f"{name}   {L:.1f} LUFS   {tp:.1f} dBTP")

    print(f"{'opening':26s} {'LUFS':>6s} {'dBTP':>6s} {'clip':>5s} {'first':>6s} {'<120':>5s} {'mid':>5s} {'>6k':>5s}")
    for name, L, tp, c, first, lo, mid, hi in rows:
        print(f"{name:26s} {L:6.1f} {tp:6.2f} {c:5d} {first:6.3f} {lo:5.0%} {mid:5.0%} {hi:5.0%}")
    if rows:
        Ls = [r[1] for r in rows]
        spread = max(Ls) - min(Ls)
        print(f"loudness spread across openings: {spread:.1f} LU")
        if spread > 3:
            fails.append(f"openings differ by {spread:.1f} LU (more than 3): some will feel louder than others")

    for loop in ("room", "riser"):
        p = os.path.join(IOS_SOUNDS, f"{loop}.wav")
        if os.path.exists(p):
            r = seam(p)
            print(f"loop seam {loop:6s}: {r:.1f}x a typical step")
            if r > 4:
                fails.append(f"{loop}.wav: seam jump {r:.1f}x a typical step (audible click)")

    if fails:
        print("\nFAIL")
        for f in fails:
            print("  - " + f)
        sys.exit(1)
    print("\nPASS")


if __name__ == "__main__":
    main()
