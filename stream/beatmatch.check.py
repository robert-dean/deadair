"""Measures how closely a blend lines up two beat grids in the pinned image, with no stretch.

See stream/beatmatch.check.liq for why there is no stretch, and stream/README.md for running it.

Each case is two click records: the outgoing one at 120 BPM with a beat exactly where the blend starts,
the incoming one with its first beat at its first sample. So the grids line up at the start of the
overlap by construction, and what the render shows is what the engine adds:

  first   where the incoming record's first audible click lands against the outgoing grid
  drift   how far apart the grids are by the end of the overlap, which is the tempo gap at work
  spread  the largest minus the smallest offset over the overlap

The cases move the boundary off a frame edge (a record of 20.013s, say), because a track boundary
lands on whatever frame it lands on and the app cannot know which.

Needs `numpy` and Docker, nothing else.
"""

import os
import shutil
import subprocess
import sys
import tempfile
import wave

import numpy as np

RATE = 44_100
IMAGE = "savonet/liquidsoap:v2.4.5"
HERE = os.path.dirname(os.path.abspath(__file__))
INCOMING_SECONDS = 20.0
BLEND = 8.0
OUTGOING_BPM = 120.0
OUTGOING_CLICK_HZ = 3000.0
INCOMING_CLICK_HZ = 5000.0
CLICK_S = 0.01
CLICK_LEVEL = 0.4
# (outgoing length in seconds, incoming BPM). Same tempo at four boundaries, then 0.5% and 1% apart.
CASES = [(20.000, 120.0), (20.013, 120.0), (20.031, 120.0), (19.987, 120.0), (20.013, 120.6), (20.013, 121.2)]


def write_record(path, seconds, bpm, click_hz, first_beat):
    count = int(round(seconds * RATE))
    mix = np.zeros(count)
    burst = CLICK_LEVEL * np.hanning(int(CLICK_S * RATE)) * np.sin(2 * np.pi * click_hz * np.arange(int(CLICK_S * RATE)) / RATE)
    beats = first_beat + np.arange(-200, 200) * 60.0 / bpm
    for beat in beats[(beats >= 0) & (beats < seconds)]:
        at = int(round(beat * RATE))
        piece = burst[: count - at]
        mix[at : at + len(piece)] += piece
    pcm = (np.clip(mix, -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(np.repeat(pcm, 2).tobytes())


def render(directory, outgoing_seconds, incoming_bpm):
    write_record(os.path.join(directory, "a.wav"), outgoing_seconds, OUTGOING_BPM, OUTGOING_CLICK_HZ, outgoing_seconds - BLEND)
    write_record(os.path.join(directory, "b.wav"), INCOMING_SECONDS, incoming_bpm, INCOMING_CLICK_HZ, 0.0)
    script = (
        "cp /s/beatmatch.check.liq /w/b.liq; chmod -R a+rw /w; "
        f"BEATMATCH_BLEND={BLEND} BEATMATCH_OUT=/w/out.wav BEATMATCH_DIR=/w timeout 100 liquidsoap /w/b.liq 2>&1 | grep -E 'rror|xception'"
    )
    subprocess.run(["docker", "run", "--rm", "--entrypoint", "sh", "-v", f"{HERE}:/s:ro", "-v", f"{directory}:/w", IMAGE, "-c", script], check=False)


def read(path):
    with wave.open(path) as source:
        frames = np.frombuffer(source.readframes(source.getnframes()), dtype="<i2").reshape(-1, source.getnchannels())
    return frames[:, 0].astype(np.float64) / 32768


def onsets(samples, hz):
    """Each click's centre, as the peak of its band's envelope. The bar is low, because the incoming
    clicks start far down the fade."""
    spectrum = np.fft.rfft(samples)
    spectrum[np.abs(np.fft.rfftfreq(len(samples), 1 / RATE) - hz) > 600.0] = 0
    env = np.convolve(np.abs(np.fft.irfft(spectrum, len(samples))), np.ones(int(0.004 * RATE)) / int(0.004 * RATE), mode="same")
    floor = 0.02 * env.max()
    found, i, gap = [], 0, int(0.15 * RATE)
    while i < len(env):
        if env[i] > floor:
            j = i + int(np.argmax(env[i : i + gap]))
            found.append(j / RATE)
            i = j + gap
        else:
            i += 1
    return np.array(found)


def main():
    work = tempfile.mkdtemp(prefix="beatmatch.")
    try:
        print(f"outgoing {OUTGOING_BPM:g} BPM, a {BLEND:g}s blend; offsets are the incoming click less the nearest outgoing one, in ms")
        for outgoing_seconds, incoming_bpm in CASES:
            render(work, outgoing_seconds, incoming_bpm)
            out = read(os.path.join(work, "out.wav"))
            start = outgoing_seconds - BLEND
            piece = out[int(start * RATE) : int(outgoing_seconds * RATE)]
            outgoing, incoming = onsets(piece, OUTGOING_CLICK_HZ), onsets(piece, INCOMING_CLICK_HZ)
            # Only incoming clicks with an outgoing click on both sides are compared, so the end of the
            # outgoing record does not read as an offset of a whole beat.
            inside = incoming[(incoming > outgoing.min()) & (incoming < outgoing.max())] if len(outgoing) else incoming
            offsets = np.array([1000 * (b - outgoing[np.argmin(np.abs(outgoing - b))]) for b in inside])
            gap = 100 * (incoming_bpm / OUTGOING_BPM - 1)
            if len(offsets) == 0:
                print(f"  {outgoing_seconds:.3f}s, {incoming_bpm:g} BPM ({gap:+.1f}%): no clicks found")
                continue
            print(
                f"  {outgoing_seconds:.3f}s, {incoming_bpm:g} BPM ({gap:+.1f}%): first {offsets[0]:+6.1f}  "
                f"drift {offsets[-1] - offsets[0]:+6.1f}  spread {offsets.max() - offsets.min():5.1f}  ({len(offsets)} clicks)"
            )
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
