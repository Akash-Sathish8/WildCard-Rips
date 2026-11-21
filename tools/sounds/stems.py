#!/usr/bin/env python3
"""Vault v4 stems: the layers the web score (apps/web/src/features/vault/audio) mixes live, on top
of synth.py's one-shots. Same rules: no samples, no licences, every sound built here, in E major.

    python3 tools/sounds/stems.py     # writes iOS WAVs + web m4a (afconvert), and the vault IR

    room            the vault's room tone, a seamless loop
    riser           the countdown: a Shepard tone that climbs forever, a seamless loop
    clank-<finish>  a mine biting the door, per metal: steel, bronze, gold, obsidian
    whoosh          the door passing the camera
    inner-appear    the legendary second vault standing up in the smoke
    inner-dial      its dial spinning: a ratchet that speeds up and settles
    inner-bolt      one of its bolts drawing back
    inner-open      it swings open: the chord the whole climb was heading for
    legend-pad      a formant "choir" under a legendary reveal
    vault-ir        impulse response of a steel room, for the reverb send (WAV on the web too:
                    AAC's priming delay would pre-delay every echo)

A human sound designer can replace any of these by dropping a file with the same name in place
(see docs/sound-brief.md); the score doesn't care where they came from.
"""
import os
import shutil
import subprocess
import sys

import numpy as np
from scipy import signal

sys.path.insert(0, os.path.dirname(__file__))
import synth  # noqa: E402  (helpers only; its __main__ doesn't run on import)
from synth import SR, E3, B3, E4, B4, E5, GS5, B5, t, noise, butter, sweep_bandpass, place, fade, finish, metal, bell, thump  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
IOS = os.path.join(ROOT, "apps", "ios", "Rip", "Resources", "Sounds")
WEB = os.path.join(ROOT, "apps", "web", "public", "sounds")
rng = np.random.default_rng(11)
E2, GS3 = 82.41, 207.65


def loop_seamless(x, overlap=0.08):
    """Folds the tail over the head with an equal-power crossfade, so the loop has no seam."""
    n = int(SR * overlap)
    head, body, tail = x[:n], x[n:-n] if n else x, x[-n:]
    k = np.linspace(0, np.pi / 2, n)
    joined = head * np.sin(k) + tail * np.cos(k)
    return np.concatenate([joined, body]) if n else x


def room():
    """Air in a steel room: brown noise under 180 Hz, a faint E2 hum, breathing slowly."""
    seconds = 4.0 + 0.08
    tt = t(seconds)
    brown = np.cumsum(noise(seconds))
    brown -= butter(brown, "low", 2.0)  # remove drift
    air = butter(brown, "low", 180, 4)
    air /= np.max(np.abs(air))
    hum = 0.25 * np.sin(2 * np.pi * E2 * tt) + 0.1 * np.sin(2 * np.pi * 2 * E2 * tt)
    breath = 0.8 + 0.2 * np.sin(2 * np.pi * tt / seconds)
    return finish(loop_seamless((air * 0.8 + hum) * breath), 0.5)


def riser():
    """A Shepard tone: octave-spaced sines all gliding up, fading in at the bottom and out at the
    top, so it climbs and never arrives. One octave per loop."""
    L = 4.0
    seconds = L + 0.08
    tt = t(seconds)
    x = np.zeros_like(tt)
    octaves = 7
    base = E2 / 2
    for k in range(octaves):
        pos = k + tt / L  # position in octaves, rising
        pos = np.mod(pos, octaves)
        freq = base * 2.0 ** pos
        amp = np.exp(-0.5 * ((pos - octaves / 2) / 1.1) ** 2)
        phase = 2 * np.pi * np.cumsum(freq) / SR
        x += amp * np.sin(phase)
    return finish(loop_seamless(x), 0.55)


CLANKS = {
    # (fundamental, decay, brightness low-pass, body thump)
    "steel": (230, 0.09, 9000, 0.35),
    "bronze": (165, 0.16, 4200, 0.5),
    "gold": (520, 0.32, 12000, 0.2),
    "obsidian": (110, 0.12, 3000, 0.8),
}


def clank(name):
    f0, decay, lp, body = CLANKS[name]
    x = metal(f0, 0.9, decay) + body * thump(160, 55, 0.03, 0.12, 0.9)
    if name == "gold":
        x += 0.5 * bell(E5, 0.9, 0.35)
    if name == "obsidian":
        x += 0.25 * bell(B5, 0.9, 0.18, 0.6)  # a glassy ping over the weight
    x = butter(x, "low", lp, 2)
    return fade(finish(x, 0.85), 0.0005, 0.05)


def whoosh():
    seconds = 0.9
    tt = t(seconds)
    center = 3200 * np.exp(-tt / 0.28) + 260
    x = sweep_bandpass(noise(seconds), center, q=1.6)
    env = np.minimum(1, tt / 0.06) * np.exp(-np.maximum(0, tt - 0.12) / 0.22)
    return fade(finish(x * env, 0.8), 0.002, 0.05)


def inner_appear():
    seconds = 1.2
    tt = t(seconds)
    swell = np.minimum(1, tt / 0.5) * np.exp(-np.maximum(0, tt - 0.55) / 0.3)
    air = sweep_bandpass(noise(seconds), 300 + 1600 * np.minimum(1, tt / 0.6), q=2.2)
    sub = np.sin(2 * np.pi * E2 * tt) + 0.4 * np.sin(2 * np.pi * B3 / 2 * tt)
    return fade(finish((0.6 * air + sub) * swell, 0.75), 0.01, 0.1)


def inner_dial():
    """A ratchet: clicks that come faster as it spins up, then space out as it settles."""
    seconds = 0.9
    mix = np.zeros(int(SR * seconds))
    n = 22
    for i in range(n):
        k = i / (n - 1)
        at = 0.85 * (0.5 - 0.5 * np.cos(np.pi * k))  # dense in the middle
        click = metal(2400 + 300 * rng.uniform(-1, 1), 0.03, 0.006)
        place(mix, click, at, 0.35 + 0.3 * np.sin(np.pi * k))
    return fade(finish(mix, 0.6), 0.0005, 0.02)


def inner_bolt():
    seconds = 0.5
    slide = sweep_bandpass(noise(0.14), np.linspace(900, 500, int(SR * 0.14)), q=4) * np.linspace(0.2, 1, int(SR * 0.14))
    mix = np.zeros(int(SR * seconds))
    place(mix, slide, 0, 0.5)
    place(mix, thump(140, 60, 0.02, 0.1, 0.4), 0.13, 1.0)
    place(mix, metal(340, 0.3, 0.05), 0.13, 0.5)
    return fade(finish(mix, 0.85), 0.001, 0.05)


def inner_open():
    seconds = 2.2
    tt = t(seconds)
    mix = np.zeros_like(tt)
    for f, g in [(E3, 0.7), (GS3, 0.5), (B3, 0.5), (E4, 0.6), (B4, 0.35), (E5, 0.3)]:
        place(mix, bell(f, seconds, 1.2, 0.7), 0, g)
    air = sweep_bandpass(noise(seconds), 800 + 3000 * np.minimum(1, tt / 0.7), q=1.4)
    mix += 0.35 * air * np.minimum(1, tt / 0.4) * np.exp(-tt / 0.9)
    mix += 0.8 * thump(90, 41, 0.06, 0.6, seconds)
    return fade(finish(mix, 0.8, drive=1.2), 0.002, 0.3)


def legend_pad():
    """Sawtooth E major through 'ah' formants: something like voices, nothing like a sample."""
    seconds = 3.6
    tt = t(seconds)
    chord = np.zeros_like(tt)
    for f in (E3, GS3, B3, E4, GS5 / 4 * 2):
        for detune in (-0.12, 0.0, 0.11):
            ff = f * (1 + detune / 100)
            chord += signal.sawtooth(2 * np.pi * ff * tt + rng.uniform(0, 6.28))
    voice = np.zeros_like(tt)
    for fc, bw, g in [(800, 90, 1.0), (1150, 110, 0.6), (2900, 160, 0.25)]:
        sos = signal.butter(2, [fc - bw, fc + bw], btype="band", fs=SR, output="sos")
        voice += g * signal.sosfilt(sos, chord)
    env = np.minimum(1, tt / 0.8) ** 2 * np.exp(-np.maximum(0, tt - 1.8) / 0.7)
    return fade(finish(voice * env, 0.6), 0.01, 0.3)


def vault_ir():
    """A steel room: a few hard early reflections, then a dense, darkening tail."""
    seconds = 2.2
    tt = t(seconds)
    tail = noise(seconds) * np.exp(-tt / 0.42)
    # Darkens as it decays: blend a heavily low-passed copy in over time.
    dark = butter(tail, "low", 1800, 2)
    k = np.minimum(1, tt / 1.2)
    ir = tail * (1 - k) + dark * k
    ir *= np.minimum(1, tt / 0.004)
    for at, g in [(0.011, 0.6), (0.023, -0.45), (0.037, 0.35), (0.052, -0.25)]:
        ir[int(SR * at)] += g
    ir[0] = 1.0
    return ir / np.sqrt(np.sum(ir ** 2)) * 0.5


def write_both(name, x, web_wav=False):
    synth.OUT = IOS
    synth.write(name, x)
    os.makedirs(WEB, exist_ok=True)
    src = os.path.join(IOS, f"{name}.wav")
    if web_wav:
        shutil.copyfile(src, os.path.join(WEB, f"{name}.wav"))
    else:
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "128000", src, os.path.join(WEB, f"{name}.m4a")], check=True)


if __name__ == "__main__":
    write_both("room", room())
    write_both("riser", riser())
    for name in CLANKS:
        write_both(f"clank-{name}", clank(name))
    write_both("whoosh", whoosh())
    write_both("inner-appear", inner_appear())
    write_both("inner-dial", inner_dial())
    write_both("inner-bolt", inner_bolt())
    write_both("inner-open", inner_open())
    write_both("legend-pad", legend_pad())
    write_both("vault-ir", vault_ir(), web_wav=True)
