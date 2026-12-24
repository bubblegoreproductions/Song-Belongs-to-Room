#!/usr/bin/env python3
"""Write a stand-in master WAV until the real one arrives.

This is NOT the release recording. It is a synthetic study piece built so the
visualizer has something honest to chew on: four sections whose sounds have
very different tails, from dry taps (a few tens of milliseconds) to long
washes (several seconds). Each event is a few partials plus a breath of noise,
all falling as exp(-t / tau), so the analysis script should recover taus that
match the ones written here.

    python make_placeholder_master.py ../master/master.wav
"""
import argparse

import numpy as np
import soundfile as sf

SR = 44100
SECONDS = 64.0

# (start s, end s, spacing s, tau range s) per section.
SECTIONS = [
    (0.5, 16.0, 0.25, (0.04, 0.12)),   # dry: tight, snapping
    (16.0, 32.0, 0.50, (0.30, 0.70)),  # small room
    (32.0, 52.0, 2.00, (1.40, 3.20)),  # long hall
    (52.0, 62.0, 0.75, (0.05, 2.50)),  # mixed
]

SCALE = [0, 3, 5, 7, 10, 12, 15, 17]  # semitones over the root


def event(out, t0, tau, freq, amp, pan, rng):
    n = int(min(SECONDS - t0, 7.0 * tau + 0.05) * SR)
    if n <= 0:
        return
    t = np.arange(n) / SR
    env = np.exp(-t / tau)
    attack = np.minimum(1.0, t / 0.002)
    tone = np.zeros(n)
    for k, w in ((1, 1.0), (2, 0.45), (3, 0.22), (5, 0.08)):
        tone += w * np.sin(2 * np.pi * freq * k * t + rng.uniform(0, 2 * np.pi))
    noise = rng.standard_normal(n)
    noise = np.convolve(noise, np.ones(8) / 8, mode="same")
    sig = (0.8 * tone + 0.25 * noise) * env * attack * amp
    i0 = int(t0 * SR)
    i1 = min(i0 + n, out.shape[0])
    out[i0:i1, 0] += sig[: i1 - i0] * (1.0 - pan)
    out[i0:i1, 1] += sig[: i1 - i0] * pan


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("out", help="where to write the stand-in WAV")
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()

    rng = np.random.default_rng(a.seed)
    out = np.zeros((int(SECONDS * SR), 2))
    root = 110.0
    for start, end, spacing, (tlo, thi) in SECTIONS:
        t = start
        while t < end:
            tau = float(np.exp(rng.uniform(np.log(tlo), np.log(thi))))
            semis = SCALE[rng.integers(len(SCALE))] + 12 * rng.integers(0, 3)
            freq = root * 2 ** (semis / 12)
            amp = rng.uniform(0.35, 0.8)
            event(out, t, tau, freq, amp, rng.uniform(0.25, 0.75), rng)
            t += spacing * rng.uniform(0.8, 1.25)
    out /= max(1e-9, np.max(np.abs(out))) / 0.89  # peak at about -1 dBFS
    sf.write(a.out, out.astype(np.float32), SR, subtype="PCM_16")
    print(f"wrote {a.out}: {SECONDS:.0f} s stand-in (not the release master)")


if __name__ == "__main__":
    main()
