#!/usr/bin/env python3
"""Bake how the room rings into a Godot resource the player loads.

    python analyze.py MASTER.wav OUT.tres [--ogg OUT.ogg]

For a whole album folder use bake_all.py, which calls this for every WAV.

Reads the master WAV and writes a Godot text resource (.tres) holding:

  env              RMS envelope at 60 frames per second, 0..1 (-72..0 dBFS)
  bands            four-band energy per frame, interleaved (low, low-mid,
                   high-mid, high), each 0..1 over a 60 dB range
  onset_time       seconds
  onset_strength   0..1, peak level just after the onset
  onset_band       dominant band at that peak (0..3)
  onset_tau        fitted decay constant in seconds: after the onset the
                   amplitude falls as exp(-t / tau), so the tail reaches
                   -60 dB after 6.91 * tau seconds

Every array is a PackedFloat32Array. The same WAV always produces the same
file, so the motion it drives is identical on every machine and every launch.

With --ogg it also writes the shipped audio: Ogg Vorbis at quality 6, whose
nominal rate is 192 kbps for 44.1/48 kHz stereo.
"""
import argparse
import os
import sys

import numpy as np
import soundfile as sf

FRAME_RATE = 60.0
FLOOR_DB = -72.0
BAND_RANGE_DB = 60.0
BAND_EDGES_HZ = (20.0, 200.0, 1000.0, 4000.0, 20000.0)
N_FFT = 2048
TAU_MIN, TAU_MAX = 0.02, 8.0
MIN_GAP_S = 0.09          # two onsets never closer than this
FIT_MAX_S = 4.0           # longest stretch of tail used for one fit
FIT_DROP_DB = 45.0        # stop fitting once the tail has fallen this far
RESOURCE_SCRIPT = "res://scripts/room_data.gd"


def db(x):
    return 20.0 * np.log10(np.maximum(x, 1e-12))


def frame_rms(x, sr, n):
    hop = sr / FRAME_RATE
    half = int(round(hop))  # window = two hops, centred on each frame
    centers = np.round(np.arange(n) * hop).astype(np.int64)
    c = np.concatenate([[0.0], np.cumsum(x.astype(np.float64) ** 2)])
    lo = np.clip(centers - half, 0, len(x))
    hi = np.clip(centers + half, 0, len(x))
    return np.sqrt((c[hi] - c[lo]) / np.maximum(hi - lo, 1))


def spectral_pass(x, sr, n):
    """Per-frame band power (n, 4) and log-spectral flux (n,)."""
    hop = sr / FRAME_RATE
    pad = np.concatenate([np.zeros(N_FFT // 2), x, np.zeros(N_FFT)])
    win = np.hanning(N_FFT).astype(np.float64)
    freqs = np.fft.rfftfreq(N_FFT, 1.0 / sr)
    band_of = np.digitize(freqs, BAND_EDGES_HZ) - 1  # -1 or 4 = outside
    bands = np.zeros((n, 4))
    flux = np.zeros(n)
    prev = None
    chunk = 512
    for s in range(0, n, chunk):
        idx = np.round(np.arange(s, min(n, s + chunk)) * hop).astype(np.int64)
        frames = np.stack([pad[i:i + N_FFT] for i in idx]) * win
        mag = np.abs(np.fft.rfft(frames, axis=1))
        power = mag ** 2
        for b in range(4):
            sel = band_of == b
            bands[s:s + len(idx), b] = power[:, sel].mean(axis=1)
        logm = np.log1p(100.0 * mag)
        for j in range(len(idx)):
            if prev is not None:
                flux[s + j] = np.maximum(logm[j] - prev, 0.0).sum()
            prev = logm[j]
    return bands, flux


def pick_onsets(flux, env_db):
    n = len(flux)
    if n == 0:
        return []
    f = flux / (np.max(flux) + 1e-12)
    w = int(FRAME_RATE * 0.5)
    gap = int(round(MIN_GAP_S * FRAME_RATE))
    onsets = []
    for i in range(1, n - 1):
        lo, hi = max(0, i - w), min(n, i + w + 1)
        local = f[lo:hi]
        thresh = np.median(local) + 0.5 * np.std(local) + 0.04
        if f[i] < thresh or f[i] < f[i - 1] or f[i] < f[i + 1]:
            continue
        if env_db[min(n - 1, i + 2)] < FLOOR_DB + 12.0:
            continue
        if onsets and i - onsets[-1] < gap:
            if f[i] > f[onsets[-1]]:
                onsets[-1] = i
            continue
        onsets.append(i)
    return onsets


def fit_tau(env_db, start, stop):
    """Fit exp(-t/tau) to the envelope from its peak after `start`."""
    seg_end = min(len(env_db), start + int(0.2 * FRAME_RATE))
    peak = start + int(np.argmax(env_db[start:seg_end])) if seg_end > start else start
    peak_db = env_db[peak]
    end = min(len(env_db), stop, peak + int(FIT_MAX_S * FRAME_RATE))
    ys = [peak_db]
    running_min = peak_db
    for i in range(peak + 1, end):
        v = env_db[i]
        if v > running_min + 3.0:   # something else started ringing
            break
        if v < peak_db - FIT_DROP_DB or v < FLOOR_DB + 3.0:
            break
        ys.append(v)
        running_min = min(running_min, v)
    if len(ys) < 3:
        return peak, None
    t = np.arange(len(ys)) / FRAME_RATE
    slope = np.polyfit(t, np.asarray(ys), 1)[0]  # dB per second
    if slope >= -0.5:
        return peak, TAU_MAX
    tau = (20.0 / np.log(10.0)) / -slope
    return peak, float(np.clip(tau, TAU_MIN, TAU_MAX))


def fmt(a):
    return ", ".join("%.5g" % v for v in a)


def write_tres(path, meta, arrays):
    lines = [
        '[gd_resource type="Resource" load_steps=2 format=3]',
        "",
        '[ext_resource type="Script" path="%s" id="1_room"]' % RESOURCE_SCRIPT,
        "",
        "[resource]",
        'script = ExtResource("1_room")',
    ]
    for k, v in meta.items():
        if isinstance(v, str):
            lines.append('%s = "%s"' % (k, v.replace('"', "'")))
        elif isinstance(v, bool):
            lines.append("%s = %s" % (k, "true" if v else "false"))
        else:
            lines.append("%s = %s" % (k, repr(v)))
    for k, a in arrays.items():
        lines.append("%s = PackedFloat32Array(%s)" % (k, fmt(a)))
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def write_ogg(path, data, sr):
    # libsndfile maps compression level c to Vorbis quality 1 - c; quality
    # 0.6 (q6) is the 192 kbps nominal setting.
    # Written in blocks: libsndfile's Vorbis encoder can crash when handed a
    # whole song in a single write.
    # A temporary name until it is complete, so an interrupted run never
    # leaves a half-written song that looks finished.
    tmp = path + ".part"
    with sf.SoundFile(tmp, "w", sr, data.shape[1], format="OGG", subtype="VORBIS",
                      compression_level=0.4) as fh:
        for i in range(0, len(data), 32768):
            fh.write(data[i:i + 32768])
    os.replace(tmp, path)
    secs = len(data) / sr
    kbps = os.path.getsize(path) * 8 / 1000.0 / max(secs, 1e-9)
    return kbps


def bake(wav, out, ogg=None, placeholder=False, quiet=False):
    """Analyse one WAV, write its .tres (and optionally its Ogg)."""
    data, sr = sf.read(wav, dtype="float32", always_2d=True)
    x = data.mean(axis=1).astype(np.float64)
    duration = len(x) / sr
    n = int(np.floor(duration * FRAME_RATE)) + 1

    rms = frame_rms(x, sr, n)
    env_db = np.maximum(db(rms) + 3.0103, FLOOR_DB)  # +3 dB: sine RMS -> peak scale
    env = np.clip((env_db - FLOOR_DB) / -FLOOR_DB, 0.0, 1.0)

    band_power, flux = spectral_pass(x, sr, n)
    band_db = 10.0 * np.log10(band_power + 1e-20)
    band_top = band_db.max(axis=0)
    bands = np.clip((band_db - (band_top - BAND_RANGE_DB)) / BAND_RANGE_DB, 0.0, 1.0)

    frames = pick_onsets(flux, env_db)
    o_time, o_strength, o_band, o_tau = [], [], [], []
    for k, f in enumerate(frames):
        stop = frames[k + 1] if k + 1 < len(frames) else n
        peak, tau = fit_tau(env_db, f, stop)
        o_time.append(f / FRAME_RATE)
        o_strength.append(float(env[peak]))
        o_band.append(float(np.argmax(bands[peak])))
        o_tau.append(tau)
    fitted = [t for t in o_tau if t is not None]
    fallback = float(np.median(fitted)) if fitted else 0.5
    o_tau = [fallback if t is None else t for t in o_tau]

    meta = {
        "source_name": os.path.basename(wav),
        "placeholder": bool(placeholder),
        "sample_rate": int(sr),
        "duration": round(float(duration), 4),
        "frame_rate": FRAME_RATE,
    }
    arrays = {
        "env": env,
        "bands": bands.reshape(-1),
        "onset_time": o_time,
        "onset_strength": o_strength,
        "onset_band": o_band,
        "onset_tau": o_tau,
    }
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    write_tres(out + ".part", meta, arrays)
    os.replace(out + ".part", out)

    taus = np.asarray(o_tau) if o_tau else np.zeros(1)
    info = {"duration": duration, "onsets": len(o_time), "kbps": None,
            "tau": (float(taus.min()), float(np.median(taus)), float(taus.max()))}
    if ogg:
        os.makedirs(os.path.dirname(os.path.abspath(ogg)), exist_ok=True)
        info["kbps"] = write_ogg(ogg, data, sr)
    if not quiet:
        print("room data  %s" % out)
        print("  duration %.2f s, %d frames at %.0f Hz" % (duration, n, FRAME_RATE))
        print("  onsets   %d" % len(o_time))
        print("  tau      min %.3f s  median %.3f s  max %.3f s" % info["tau"])
        if ogg:
            print("audio      %s (Ogg Vorbis q6, measured %.0f kbps)" % (ogg, info["kbps"]))
    return info


def main():
    ap = argparse.ArgumentParser(description="Bake the room's decay into a Godot resource.")
    ap.add_argument("wav", help="master WAV")
    ap.add_argument("out", help="output .tres for the player")
    ap.add_argument("--ogg", help="also write the shipped Ogg Vorbis here")
    ap.add_argument("--placeholder", action="store_true",
                    help="mark the data as coming from a stand-in master")
    a = ap.parse_args()
    bake(a.wav, a.out, a.ogg, a.placeholder)
    return 0


if __name__ == "__main__":
    sys.exit(main())
