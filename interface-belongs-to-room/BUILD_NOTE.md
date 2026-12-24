# Build note: Pinky (Interface Belongs to Room, Vol. 1)

**Local MP3 playback on desktop.** Open `project.godot` and run with F5. Press **O** to select the MP3 folder on PHOTOX, or drag that folder onto the window. The folder is remembered on this computer. Press **L** for tracks. Use one file per song, named by track title or the slug from `assets/tracks/baked.txt`. No WAV masters or baking are needed. Keep the MP3s outside the project.

The instructions below describe the original export workflow. Running the bake scripts can overwrite the preserved room data.

**Engine:** Godot 4.4.1-stable (official), GDScript, Compatibility renderer.
**Export templates:** 4.4.1.stable (`Godot_v4.4.1-stable_export_templates.tpz`,
SHA-512 `8f461c7d…15e441`, checked against the published SHA512-SUMS.txt).
**Analysis:** Python 3.9+, numpy, soundfile (see `analysis/README.md`).

Below, `godot` is the Godot 4.4.1 editor binary. On this Mac it lives at
`~/Library/Application Support/craft-anything/engines/godot/Godot_v4.4.1-stable.app/Contents/MacOS/Godot`.
Run everything from this folder (`app/`).

## Adding songs (the whole album)

1. Put each song's master WAV in `master/`. Name them however you like;
   "02 Wild Horses.wav" becomes the song "Wild Horses".
2. Run one command from `app/`:

   ```sh
   sh tools/build_all.sh
   ```

   It bakes every new or changed WAV, adds a section per new song to
   `assets/text/tracks.txt`, exports all four builds, and copies the songs
   into `builds/web/tracks/`.
3. Open `assets/text/tracks.txt` and fill in each song's title, songwriter,
   date, room and notes. Move whole sections to change the order. Then run
   `sh tools/build_all.sh` again (unchanged songs are skipped, so it's quick).
4. Upload the whole `builds/web/` folder, `tracks/` included. The page loads
   without the songs, and each song downloads when it's first played.

To take a song out, move its WAV out of `master/` and rebuild.

## 1. Bake (done by build_all.sh)

```sh
analysis/.venv/bin/python analysis/bake_all.py master .
```

## 2. Import

```sh
godot --headless --path . --import
```

## 3. Export every target (done by build_all.sh)

```sh
godot --headless --path . --export-release macOS   builds/macos/Pinky-macOS.zip
godot --headless --path . --export-release Windows builds/windows/Pinky.exe
godot --headless --path . --export-release Linux   builds/linux/Pinky.x86_64
godot --headless --path . --export-release Web     builds/web/index.html
cp assets/tracks/*.ogg builds/web/tracks/
```

| target | output | notes |
| --- | --- | --- |
| macOS | `.zip` holding `Pinky.app` | universal (arm64 + x86_64), ad-hoc signed, not notarized: Gatekeeper warns on first open (right-click > Open) |
| Windows | one `.exe`, data embedded | x86_64, unsigned (SmartScreen may warn) |
| Linux | one `.x86_64`, data embedded | x86_64; `chmod +x` after download |
| Web | `builds/web/` with `tracks/` | single-threaded, no special headers: serve the folder from any static host; songs load on demand from `tracks/` |

The web build is the front door for press. The native builds are for
people who want the object on a drive.

## 4. Check

```sh
godot --headless --path . --script res://tools/selftest.gd
```

It prints one JSON assertion per line and exits 0 when all pass. It also
writes `assets/text/fidelity.txt`, the FIDELITY page in the drawer, so
re-export after running it.

Plain `--headless` uses Godot's simulated audio device, whose clock runs
about 7% slow and mixes in coarse chunks. For the release numbers, run it
against the real output device:

```sh
godot --headless --audio-driver CoreAudio --path . --script res://tools/selftest.gd    # macOS
godot --headless --audio-driver WASAPI    --path . --script res://tools/selftest.gd    # Windows
godot --headless --audio-driver PulseAudio --path . --script res://tools/selftest.gd   # Linux
```

The self-test plays muted.

## 4b. Play test

```sh
godot --path . --self-test shots/self_test.json
```

This opens the player and drives it with scripted mouse and keyboard input
for about five seconds: play/pause, seek (click, drag, arrows), the readouts,
volume and mute, visualizer modes, the drawer and its pages, and 1x/2x/3x.
It writes one pass/fail line per step to the JSON file and quits. It plays
muted, ignores the real mouse while it runs, and leaves saved settings alone.
The exported apps accept the same option.

## 5. Screenshots

```sh
godot --path . --screenshot shots/now.png
godot --path . -- --mute --shot=$PWD/shots/deck.png --at=33 --mode=0
godot --path . -- --mute --shot=$PWD/shots/drawer.png --drawer --page=1
godot --path . -- --mute --shot=$PWD/shots/card.png --card
```

## Layout of the project

- `project.godot`: 288 x 120 viewport, stretch `viewport` / `keep` /
  `integer`, not resizable, Nearest filtering.
- `scripts/main.gd`: window, SubViewport, scale (1x/2x/3x through
  `DisplayServer.window_set_size()`, saved to `user://settings.cfg`), the
  in-window drawer (window grows to 288 x 216), keyboard.
- `scripts/audio_deck.gd`: one AudioStreamPlayer on the `Release` bus, and
  the clock: `get_playback_position() + get_time_since_last_mix() - get_output_latency()`.
- `scripts/deck.gd`: every control, drawn on the logical grid, plus mouse
  input. `scripts/layout.gd` holds every hit rectangle.
- `scripts/visualizer.gd` + `shaders/visualizer.gdshader`: three
  decay-driven modes at 15 fps, read from `assets/room/single.tres`.
- `shaders/palette_dither.gdshader`: the full-screen 16-colour quantize with
  4x4 ordered dither over the SubViewport.
- `scripts/title_card.gd`: the browser's opening click.
- `scripts/tracklist.gd`: the album, read from `assets/text/tracks.txt` and
  `assets/tracks/baked.txt`.
- `assets/`: palette, typeface, text; `assets/tracks/`: each song's room data
  and Ogg. `master/`: the WAVs (not shipped). `assets/audio/` and
  `assets/room/` hold the retired stand-in and are left out of every build.
- In the browser the canvas fills the page, and the deck is scaled by the
  same integer steps and centred inside it.
