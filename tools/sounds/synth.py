#!/usr/bin/env python3
"""Synthesizes the vault opening's sounds. No samples, no licences: every file is built
here from sines and filtered noise, so the app owns all of it.

    python3 tools/sounds/synth.py            # writes apps/ios/Rip/Resources/Sounds/*.wav

One file per beat of the opening (see VaultOpening.swift):

    mine1-3    a mine clamping onto the door: bite, latch, weight
    tick0-3    one blink of the arming lights; the pitch steps up as the countdown tightens
    drone      the room while the mines count down (loops seamlessly)
    charge     the held breath: a whine that climbs and cuts out
    blast      the charges, the door passing the camera, what's left falling
    tier1-4    the vault's light climbing a tier: a rising arpeggio, one note per tier
    reveal0-4  the light finding the bottle; a fuller chord the better the pull
    count0-4   the value running up; land-win / land-even close it

Everything is in E major so the climb resolves into the reveal.
"""
import os
import wave

import numpy as np
from scipy import signal

SR = 44_100
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "ios", "Rip", "Resources", "Sounds")
rng = np.random.default_rng(7)

E3, B3, E4, B4 = 164.81, 246.94, 329.63, 493.88
E5, FS5, GS5, B5 = 659.26, 739.99, 830.61, 987.77
E6, FS6, GS6, B6 = 1318.51, 1479.98, 1661.22, 1975.53


def t(seconds):
    return np.arange(int(SR * seconds)) / SR


def noise(seconds):
    return rng.uniform(-1, 1, int(SR * seconds))


def butter(x, kind, cutoff, order=2):
    sos = signal.butter(order, cutoff, btype=kind, fs=SR, output="sos")
    return signal.sosfilt(sos, x)


def sweep_lowpass(x, cutoff):
    """One-pole low-pass, twice, with a cutoff that changes sample by sample."""
    a = 1 - np.exp(-2 * np.pi * np.asarray(cutoff) / SR)
    y = np.empty_like(x)
    s1 = s2 = 0.0
    for i in range(len(x)):
        s1 += a[i] * (x[i] - s1)
        s2 += a[i] * (s1 - s2)
        y[i] = s2
    return y


def sweep_bandpass(x, center, q=3.0):
    """State-variable band-pass with a moving center."""
    y = np.empty_like(x)
    low = band = 0.0
    f = 2 * np.sin(np.pi * np.minimum(np.asarray(center), SR / 6.5) / SR)
    for i in range(len(x)):
        low += f[i] * band
        high = x[i] - low - band / q
        band += f[i] * high
        y[i] = band
    return y


def place(mix, x, at, gain=1.0):
    i = int(SR * at)
    n = min(len(x), len(mix) - i)
    if n > 0:
        mix[i:i + n] += x[:n] * gain


def fade(x, head=0.002, tail=0.01):
    x = x.copy()
    h, tl = int(SR * head), int(SR * tail)
    if h:
        x[:h] *= np.linspace(0, 1, h)
    if tl:
        x[-tl:] *= np.linspace(1, 0, tl)
    return x


def finish(x, peak=0.9, drive=None):
    if drive:
        x = np.tanh(x * drive / np.max(np.abs(x)))
    return x / np.max(np.abs(x)) * peak


def write(name, x):
    os.makedirs(OUT, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2")
    with wave.open(os.path.join(OUT, f"{name}.wav"), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(pcm.tobytes())
    print(f"{name:10s} {len(x) / SR:5.2f}s")


def bell(freq, seconds, decay, bright=1.0):
    """A struck bell: inharmonic partials, the high ones dying first."""
    tt = t(seconds)
    x = np.zeros_like(tt)
    for k, (ratio, amp) in enumerate([(1, 1), (2.0, 0.5), (3.0, 0.26), (4.2, 0.2), (5.4, 0.12), (6.8, 0.07)]):
        if freq * ratio > SR * 0.45:
            continue
        x += amp * (bright ** k) * np.sin(2 * np.pi * freq * ratio * tt + rng.uniform(0, 6.28)) * np.exp(-tt / (decay / (1 + 0.7 * k)))
    return x * np.minimum(1, tt / 0.002)


def metal(freq, seconds, decay):
    """Steel on steel: a short clank of unrelated partials."""
    tt = t(seconds)
    x = np.zeros_like(tt)
    for ratio, amp, d in [(1, 1, 1), (2.32, 0.6, 0.8), (3.86, 0.45, 0.55), (5.17, 0.3, 0.4), (6.71, 0.2, 0.28), (8.9, 0.12, 0.2)]:
        x += amp * np.sin(2 * np.pi * freq * ratio * tt + rng.uniform(0, 6.28)) * np.exp(-tt / (decay * d))
    return x


def thump(start, end, glide, decay, seconds):
    """A sine that drops in pitch as it dies: weight landing."""
    tt = t(seconds)
    freq = end + (start - end) * np.exp(-tt / glide)
    return np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-tt / decay)


# ---------------------------------------------------------------------------------------

def mine(pitch):
    x = np.zeros(int(SR * 0.42))
    click = butter(noise(0.006), "highpass", 2200) * np.exp(-t(0.006) / 0.0015)
    place(x, click, 0, 0.9)
    place(x, metal(520 * pitch, 0.3, 0.085), 0, 0.5)
    place(x, thump(170, 62, 0.02, 0.06, 0.25), 0, 1.0)
    # The latch closing a moment later: ka-chunk.
    place(x, click, 0.034, 0.5)
    place(x, metal(840 * pitch, 0.2, 0.04), 0.034, 0.22)
    place(x, thump(120, 55, 0.015, 0.04, 0.2), 0.034, 0.45)
    return fade(finish(x, 0.9, drive=1.4))


def tick(freq):
    tt = t(0.085)
    env = np.minimum(1, tt / 0.0015) * np.exp(-tt / 0.02)
    x = (np.sin(2 * np.pi * freq * tt) + 0.18 * np.sin(2 * np.pi * freq * 3 * tt) + 0.1 * np.sin(2 * np.pi * freq * 0.5 * tt)) * env
    return fade(finish(x, 0.55))


def drone():
    """A room holding its breath. Every component repeats exactly over the loop."""
    seconds = 4.0
    tt = t(seconds)
    x = np.zeros_like(tt)
    for freq, amp in [(41.25, 0.9), (82.5, 0.8), (82.75, 0.6), (123.5, 0.45), (165.0, 0.3), (247.25, 0.16), (330.0, 0.1)]:
        f = round(freq * seconds) / seconds
        saw = sum(np.sin(2 * np.pi * f * h * tt) / h for h in range(1, 7))
        x += amp * saw
    x *= 0.8 + 0.2 * np.sin(2 * np.pi * 0.5 * tt)
    x = butter(x, "lowpass", 520)
    # Loop a bed of air under it by crossfading the noise into itself.
    air = butter(noise(seconds + 0.5), "bandpass", [180, 900])
    n, cross = len(tt), int(SR * 0.5)
    air[:cross] = air[:cross] * np.linspace(0, 1, cross) + air[n:n + cross] * np.linspace(1, 0, cross)
    x += 0.25 * np.max(np.abs(x)) * air[:n] / np.max(np.abs(air))
    return finish(x, 0.7)


def charge():
    seconds = 0.46
    tt = t(seconds)
    k = tt / seconds
    freq = 240 * (3400 / 240) ** k
    phase = 2 * np.pi * np.cumsum(freq) / SR
    tone = np.sin(phase) + 0.4 * np.sin(2 * phase) + 0.2 * np.sin(3 * phase)
    tremolo = 0.75 + 0.25 * np.sin(2 * np.pi * np.cumsum(12 + 40 * k) / SR)
    riser = sweep_bandpass(noise(seconds), 500 * (9000 / 500) ** k, q=2.5)
    x = (tone * tremolo * 0.7 + riser * 0.5) * k ** 2.2
    return fade(finish(x, 0.8), 0.002, 0.004)


def blast():
    seconds = 3.2
    x = np.zeros(int(SR * seconds))
    tt = t(seconds)

    for i, gain in enumerate([1.0, 0.8, 0.72]):
        at = i * 0.06
        place(x, noise(0.02) * np.exp(-t(0.02) / 0.004), at, gain)
        place(x, thump(128, 36, 0.085, 0.5, 1.6), at, 1.1 * gain)

    body = sweep_lowpass(noise(seconds), 140 + 9500 * np.exp(-tt / 0.17))
    body *= np.minimum(1, tt / 0.003) * (0.75 * np.exp(-tt / 0.33) + 0.25 * np.exp(-tt / 1.05))
    x += body * 1.6

    brown = np.cumsum(noise(seconds))
    brown = butter(brown - np.mean(brown), "bandpass", [28, 130])
    x += 0.9 * brown / np.max(np.abs(brown)) * np.exp(-tt / 0.85)

    # The door going past the lens: air shoved aside, rising then falling away.
    w = t(0.75)
    k = w / 0.75
    center = 260 + 2100 * np.exp(-((k - 0.62) / 0.2) ** 2)
    whoosh = sweep_bandpass(noise(0.75), center, q=1.6) * np.exp(-((k - 0.62) / 0.17) ** 2)
    place(x, whoosh / np.max(np.abs(whoosh)), 0.085, 0.55)
    place(x, metal(310, 0.9, 0.3), 0.09, 0.16)

    # What's left: bolts and grit coming down.
    for _ in range(34):
        at = rng.uniform(0.35, 2.4)
        grain = np.sin(2 * np.pi * rng.uniform(2200, 7500) * t(0.04)) * np.exp(-t(0.04) / rng.uniform(0.004, 0.012))
        place(x, grain, at, rng.uniform(0.03, 0.12) * (1 - at / 3))
    for at, freq in [(0.62, 1240), (0.9, 980), (1.22, 1510), (1.7, 1120)]:
        place(x, metal(freq, 0.35, 0.07), at, 0.07)

    return fade(finish(x, 0.98, drive=2.2), 0.0005, 0.25)


def tier(step):
    freq = [E5, GS5, B5, E6][step - 1]
    gain = [0.6, 0.7, 0.82, 0.95][step - 1]
    seconds = 1.3
    x = bell(freq, seconds, 0.42)
    tt = t(seconds)
    x += 0.3 * np.sin(2 * np.pi * freq / 2 * tt) * np.minimum(1, tt / 0.02) * np.exp(-tt / 0.5)
    place(x, butter(noise(0.01), "highpass", 6000) * np.exp(-t(0.01) / 0.002), 0, 0.25)
    place(x, thump(110 + 12 * step, 60, 0.03, 0.09, 0.3), 0, 0.5)
    return fade(finish(x, 0.9 * gain), 0.001, 0.08)


def reveal(rank):
    notes = [
        [E4, B4],
        [E4, B4, E5],
        [E4, B4, E5, GS5],
        [E3, E4, B4, E5, GS5, B5],
        [E3, B3, E4, B4, E5, GS5, B5, E6, FS6, GS6],
    ][rank]
    seconds = [1.3, 1.6, 2.0, 2.6, 3.4][rank]
    decay = [0.45, 0.6, 0.85, 1.15, 1.7][rank]
    x = np.zeros(int(SR * seconds))

    # The bottle coming forward, and landing.
    w = t(0.3)
    k = w / 0.3
    whoosh = sweep_bandpass(noise(0.3), 3200 * (500 / 3200) ** k, q=1.4) * np.sin(np.pi * k) ** 2
    place(x, whoosh / np.max(np.abs(whoosh)), 0, 0.22)
    place(x, thump(120, 48, 0.05, 0.16, 0.6), 0.02, 0.55 + 0.08 * rank)

    strum = 0.03 - 0.001 * rank
    for i, freq in enumerate(notes):
        for cents in ([0] if rank < 3 else [-5, 5]):
            f = freq * 2 ** (cents / 1200)
            place(x, bell(f, seconds - i * strum - 0.05, decay * (1.2 if freq < 300 else 1.0), bright=0.9),
                  0.03 + i * strum, 0.5 / (1 + 0.12 * i) / (1 if rank < 3 else 1.6))

    if rank >= 2:
        scale = [E6, FS6, GS6, B6, 2 * E6, 2 * FS6, 2 * GS6]
        for _ in range([0, 0, 14, 36, 80][rank]):
            at = rng.uniform(0.12, seconds * 0.7)
            ping = np.sin(2 * np.pi * rng.choice(scale) * t(0.2)) * np.exp(-t(0.2) / rng.uniform(0.02, 0.06))
            place(x, ping, at, rng.uniform(0.02, 0.07) * (1 - at / seconds))
    if rank == 4:
        tt = t(seconds)
        x += 0.25 * np.sin(2 * np.pi * E3 / 2 * tt) * np.minimum(1, tt / 0.25) * np.exp(-tt / 1.4)

    return fade(finish(x, [0.5, 0.6, 0.72, 0.85, 0.95][rank]), 0.002, 0.3)


def count(rank):
    """Ticks that slow as the number lands. Matches Haptics.countUp."""
    run = 0.6 + 0.22 * rank
    x = np.zeros(int(SR * (run + 0.1)))
    ticks = max(6, int(run * 16))
    for i in range(ticks):
        k = i / (ticks - 1)
        at = run * (1 - (1 - k) ** 2.2) * 0.96
        freq = 1900 + 700 * k
        g = np.sin(2 * np.pi * freq * t(0.03)) * np.exp(-t(0.03) / 0.005)
        place(x, g, at, 0.5 + 0.3 * k)
    return fade(finish(x, 0.4))


def land(win):
    seconds = 1.1 if win else 0.5
    x = np.zeros(int(SR * seconds))
    if win:
        place(x, bell(B5, 1.0, 0.35), 0, 0.7)
        place(x, bell(E6, 1.0, 0.5), 0.085, 1.0)
        place(x, bell(GS6, 0.9, 0.4), 0.17, 0.5)
    else:
        place(x, bell(E5, 0.45, 0.16, bright=0.6), 0, 0.8)
    place(x, thump(140, 70, 0.02, 0.05, 0.2), 0, 0.5)
    return fade(finish(x, 0.7 if win else 0.4), 0.001, 0.1)


if __name__ == "__main__":
    for i, pitch in enumerate([1.0, 1.06, 1.12]):
        write(f"mine{i + 1}", mine(pitch))
    for i, freq in enumerate([1480, 1760, 2093, 2489]):
        write(f"tick{i}", tick(freq))
    write("drone", drone())
    write("charge", charge())
    write("blast", blast())
    for step in range(1, 5):
        write(f"tier{step}", tier(step))
    for rank in range(5):
        write(f"reveal{rank}", reveal(rank))
        write(f"count{rank}", count(rank))
    write("land-win", land(True))
    write("land-even", land(False))
