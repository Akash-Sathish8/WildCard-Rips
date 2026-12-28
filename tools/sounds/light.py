#!/usr/bin/env python3
"""First Light's own sounds (web only): what the player's light, and the vault's bolts, are heard as.
Same rules as synth.py and stems.py: no samples, no licences, all in E major.

    python3 tools/sounds/light.py     # writes apps/web/public/sounds/*.m4a (needs ffmpeg)

    light-hum   the light resting on the pull: a glass rim, bowed. A seamless loop on E; the app
                raises its pitch to B as more of the pull is found
    bolt-on     one of the vault's bolts coming on: a relay thrown, and the lamp behind it
    heartbeat   an epic's bolts beating once
    lamp        a common: one good lamp switched on. Short, warm, finished
    ignition    all eight bolts at once, a legendary standing in them
"""
import os
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import synth  # noqa: E402
from synth import SR, E3, B3, E4, B4, E5, GS5, B5, E6, t, noise, butter, sweep_bandpass, place, fade, finish, metal, bell, thump  # noqa: E402
from stems import loop_seamless, GS3  # noqa: E402

WEB = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "web", "public", "sounds")


def light_hum():
    seconds = 3.0 + 0.12
    tt = t(seconds)
    x = np.zeros_like(tt)
    # A rim's partials, each a close pair, so it shimmers instead of buzzing.
    for ratio, amp in [(1, 1.0), (2.0, 0.42), (3.01, 0.2), (4.7, 0.07)]:
        for beat in (-0.33, 0.33):
            x += amp * np.sin(2 * np.pi * (E4 * ratio + beat * ratio) * tt)
    air = butter(noise(seconds), "bandpass", [900, 2600]) * 0.12
    return finish(loop_seamless(x + air, 0.12), 0.5)


def bolt_on():
    seconds = 0.55
    x = np.zeros(int(SR * seconds))
    click = butter(noise(0.005), "highpass", 2600) * np.exp(-t(0.005) / 0.0012)
    place(x, click, 0, 0.8)
    place(x, metal(410, 0.3, 0.05), 0.002, 0.35)
    place(x, thump(150, 74, 0.02, 0.09, 0.35), 0.002, 0.9)
    tt = t(0.5)
    glow = (np.sin(2 * np.pi * E4 * tt) + 0.4 * np.sin(2 * np.pi * B4 * tt)) * np.minimum(1, tt / 0.03) * np.exp(-tt / 0.16)
    place(x, glow, 0.02, 0.28)
    return fade(finish(x, 0.85), 0.0005, 0.06)


def heartbeat():
    seconds = 0.6
    x = np.zeros(int(SR * seconds))
    for at, g, f in [(0, 1.0, 96), (0.13, 0.62, 82)]:
        place(x, thump(f * 1.7, f, 0.03, 0.13, 0.45), at, g)
        # What a phone's speaker can play of it.
        place(x, thump(f * 4.2, f * 2.6, 0.02, 0.05, 0.2), at, 0.45 * g)
    tt = t(seconds)
    x += 0.12 * (np.sin(2 * np.pi * E3 * tt) + np.sin(2 * np.pi * GS3 * tt) + np.sin(2 * np.pi * B3 * tt)) * np.exp(-tt / 0.16) * np.minimum(1, tt / 0.01)
    return fade(finish(x, 0.9, drive=1.5), 0.001, 0.08)


def lamp():
    seconds = 0.9
    x = np.zeros(int(SR * seconds))
    click = butter(noise(0.007), "bandpass", [1400, 6000]) * np.exp(-t(0.007) / 0.002)
    place(x, click, 0, 0.5)
    place(x, thump(170, 88, 0.02, 0.07, 0.25), 0, 0.6)
    place(x, bell(E4, 0.85, 0.3, 0.55), 0.012, 0.7)
    place(x, bell(B4, 0.8, 0.24, 0.5), 0.03, 0.4)
    return fade(finish(x, 0.62), 0.0005, 0.12)


def ignition():
    seconds = 2.6
    tt = t(seconds)
    x = np.zeros_like(tt)
    place(x, thump(130, 46, 0.05, 0.4, 1.2), 0, 0.9)
    place(x, metal(230, 0.9, 0.16), 0, 0.3)
    for i, f in enumerate([E3, B3, E4, GS5 / 2, B4, E5, GS5, B5, E6]):
        for cents in (-6, 6):
            place(x, bell(f * 2 ** (cents / 1200), seconds - 0.05 - i * 0.02, 1.5, 0.75), 0.012 * i, 0.34 / (1 + 0.1 * i))
    air = sweep_bandpass(noise(seconds), 900 + 4200 * np.minimum(1, tt / 0.5), q=1.2)
    x += 0.22 * air * np.minimum(1, tt / 0.06) * np.exp(-tt / 0.7)
    return fade(finish(x, 0.92, drive=1.2), 0.001, 0.4)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        synth.OUT = tmp
        for name, x in [("light-hum", light_hum()), ("bolt-on", bolt_on()), ("heartbeat", heartbeat()), ("lamp", lamp()), ("ignition", ignition())]:
            synth.write(name, x)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(tmp, f"{name}.wav"), "-c:a", "aac", "-b:a", "128k", os.path.join(WEB, f"{name}.m4a")], check=True)
