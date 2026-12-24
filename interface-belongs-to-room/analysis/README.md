# Room analysis

`bake_all.py` prepares every song for the player in one command:

```sh
.venv/bin/python bake_all.py          # reads ../master, writes into ..
```

For each WAV in `master/` it writes `assets/tracks/<name>.tres` (how the room
rings, which drives the visualizer) and `assets/tracks/<name>.ogg` (the audio
that ships). It adds a section for each new song to `assets/text/tracks.txt`,
where you set the title, songwriter, date, room and notes, and change the
order. Songs that haven't changed since the last bake are skipped.

`analyze.py` is the single-song tool that `bake_all.py` calls; it is still
there if you want one file at a time.

## Setup (once)

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## One song by hand

```sh
.venv/bin/python analyze.py ../master/master.wav ../assets/tracks/master.tres --ogg ../assets/tracks/master.ogg
```

- First argument: the master WAV (any rate, mono or stereo, 16/24/32-bit).
- Second argument: the resource the player loads, `assets/tracks/<name>.tres`.
- `--ogg PATH` also writes the shipped audio as Ogg Vorbis at quality 6,
  the 192 kbps nominal setting. The WAV stays in `master/` and does not ship.
- `--placeholder` marks the data as coming from a stand-in master.

It prints the duration, the number of onsets and the spread of decay times,
for example:

```
room data  ../assets/room/single.tres
  duration 64.00 s, 3841 frames at 60 Hz
  onsets   116
  tau      min 0.041 s  median 0.117 s  max 2.938 s
```

## What is in the resource

All arrays are `PackedFloat32Array`.

| field | meaning |
| --- | --- |
| `env` | RMS envelope, 60 values per second, 0..1 over -72..0 dBFS |
| `bands` | four bands per frame, interleaved: below 200 Hz, 200 Hz-1 kHz, 1-4 kHz, above 4 kHz; each 0..1 over a 60 dB range |
| `onset_time` | onset times in seconds (spectral-flux peaks, at least 90 ms apart) |
| `onset_strength` | envelope level at the peak just after the onset, 0..1 |
| `onset_band` | the band that dominates at that peak, 0..3 |
| `onset_tau` | fitted decay constant, seconds |

`tau` comes from a straight-line fit to the envelope in dB, from the peak
after the onset until the next onset, a 45 dB fall, the noise floor, a
re-excitation of more than 3 dB, or 4 seconds, whichever comes first. The
amplitude then falls as `exp(-t / tau)`, so the tail reaches -60 dB after
`6.91 * tau` seconds. An onset whose tail is cut too short to fit takes the
median of the others.

The same WAV always gives the same file, so the motion on screen is
identical on every machine and every launch. Nothing in the player listens
to the live audio bus.

## The stand-in master

`make_placeholder_master.py` writes a 64-second synthetic study piece. It is
no longer in the album; it's kept for testing. It has four sections with
planted decay times (dry 0.04-0.12 s, small room 0.3-0.7 s, long hall
1.4-3.2 s, mixed). The analysis recovers them: median fitted tau per section
is 0.07, 0.44, 1.95 and 0.58 s.
