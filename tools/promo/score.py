"""Lays the app's own sounds back under a take.

Simulator screen recordings carry no audio. With DEMO_CUE_LOG=1 the app logs every sound
it plays, with wall-clock times (see Sounds.swift); shoot.sh saves that log beside the take.
The blast's flash is the one frame that can be found in the picture, so it pins the log to
the video's clock, and from there every cue lands where it was heard.
"""
import os
import re
import subprocess
import wave

import numpy as np

SR = 44_100
SOUNDS = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "ios", "Rip", "Resources", "Sounds")
_cache = {}


def sound(name):
    if name not in _cache:
        with wave.open(os.path.join(SOUNDS, f"{name}.wav"), "rb") as f:
            _cache[name] = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype(np.float64) / 32768
    return _cache[name]


def duration(video):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video],
                         capture_output=True, text=True).stdout
    return float(out.strip())


def flash_time(video):
    """When the blast's flash first shows: the biggest jump in brightness between frames."""
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", video, "-vf",
         "fps=60,scale=64:-1,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"],
        capture_output=True, text=True).stdout
    times = [float(x) for x in re.findall(r"pts_time:([\d.]+)", out)]
    luma = [float(x) for x in re.findall(r"YAVG=([\d.]+)", out)]
    jumps = [luma[i] - luma[i - 1] for i in range(1, len(luma))]
    if not jumps or max(jumps) < 25:
        return None
    return times[jumps.index(max(jumps)) + 1]


def cues(path):
    rows = []
    if not os.path.exists(path):
        return rows
    for line in open(path):
        parts = line.rstrip("\n").split("\t")
        if len(parts) == 5:
            rows.append((float(parts[0]), parts[1], parts[2], float(parts[3]), float(parts[4])))
    return rows


class Take:
    """A take, the times of its beats on the video's own clock, and its soundtrack."""

    def __init__(self, video):
        self.video = video
        self.length = duration(video)
        self.flash = flash_time(video)
        rows = cues(os.path.splitext(video)[0] + ".cues")
        blast = next((t for t, verb, name, _, _ in rows if name == "blast"), None)
        # The flash is drawn on the frame after the cue fires.
        shift = (self.flash - 1 / 60 - blast) if (blast is not None and self.flash is not None) else None
        self.cues = [(t + shift, verb, name, vol, dur) for t, verb, name, vol, dur in rows] if shift is not None else []

    def at(self, prefix, which=0):
        """Video time of the nth cue whose sound starts with `prefix`."""
        hits = [t for t, verb, name, _, _ in self.cues if verb in ("play", "loop") and name.startswith(prefix)]
        return hits[which] if hits and -len(hits) <= which < len(hits) else None

    def audio(self):
        n = int(SR * (self.length + 4))
        mix = np.zeros(n)
        drone_events = []
        for t, verb, name, vol, dur in self.cues:
            if name == "drone":
                drone_events.append((t, verb, vol, dur))
            elif verb == "play" and t >= 0:
                x = sound(name) * vol
                i = int(SR * t)
                m = min(len(x), n - i)
                if m > 0:
                    mix[i:i + m] += x[:m]
        mix += self._drone(drone_events, n)
        return mix[: int(SR * self.length)]

    def _drone(self, events, n):
        """The looping drone, following the volume moves the app made."""
        if not events:
            return np.zeros(n)
        env = np.zeros(n)
        level, cursor, playing = 0.0, 0, False
        for t, verb, vol, dur in events:
            i = max(0, int(SR * t))
            if playing:
                env[cursor:i] = level
            target = 0.0 if verb == "stop" else vol
            j = min(n, i + max(1, int(SR * dur)))
            start = 0.0 if verb == "loop" else level
            env[i:j] = np.linspace(start, target, j - i)
            level, cursor, playing = target, j, verb != "stop"
        if playing:
            env[cursor:] = level
        loop = sound("drone")
        first = max(0, int(SR * events[0][0]))
        tiled = np.zeros(n)
        reps = int(np.ceil((n - first) / len(loop)))
        tiled[first:] = np.tile(loop, reps)[: n - first]
        return tiled * env
