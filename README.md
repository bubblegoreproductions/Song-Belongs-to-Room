# Song Belongs to Room

Two independent Craft Anything prototypes by Brice Frillici explore how a recording carries the space around it. **PINKY** draws the decay of a song as it plays. **The Room Remembers** lets a listener walk through a mix and save the route for someone else.

| Directory | Where to start |
| --- | --- |
| [interface-belongs-to-room](interface-belongs-to-room/) | Open `project.godot` to inspect PINKY’s album player, deck and visualizer. Press **O** to select the local MP3 folder. |
| [the-room-remembers](the-room-remembers/) | Open `index.html` for the browser demo or serve the folder locally to use Studio. |
| [docs](docs/MIGRATION.md) | Shared migration notes and development direction. |

## PINKY · Interface Belongs to Room, Vol. 1

The [50-track web release](interface-belongs-to-room/web/README.md) includes the original 31 rooms and 19 additional visual analyses. The release builder creates a local listening copy and a separate encrypted Netlify package from privately supplied audio.

The Godot 4.4 project uses GDScript and the Compatibility renderer. [main.gd](interface-belongs-to-room/scripts/main.gd) connects the transport, track list, scrolling credits, liner drawer and visualizer. The seek bar, time display and shader share a playback clock. Rings, strings and drift redraw at 15 frames per second from the same song position, including after a seek. The bitmap font, 16 greys, dithering and pixel layout are part of the work.

- [baked.txt](interface-belongs-to-room/assets/tracks/baked.txt) indexes 31 tracks. Each matching `.tres` stores a 60 Hz envelope, four frequency bands, onsets and decay estimates. [tracks.txt](interface-belongs-to-room/assets/text/tracks.txt) provides ordering and credits. Preserve the retired tracks and single-room resource too.
- Desktop PINKY reads MP3s directly from your chosen folder. Legacy bundled OGG playback remains available when no local folder is accessible. The Godot web export still requests OGGs. The separate [browser listener](interface-belongs-to-room/web/README.md) can package private MP3 listening invitations for Netlify. The [original build notes](interface-belongs-to-room/BUILD_NOTE.md) describe a WAV-to-OGG workflow using Python, NumPy and SoundFile. Running the batch bake can rewrite the supplied data.
- The [Rust workspace](interface-belongs-to-room/Cargo.toml) includes a renderer and sidecar format in `ibr-core`, offline analysis in `ibr-analyze`, and native and web audio modules in `ibr-player`. The player’s [entry point](interface-belongs-to-room/crates/ibr-player/src/main.rs) is empty. Its separate asset module references files absent from this package. Use Godot for the interface.

## The Room Remembers

The [listener](the-room-remembers/index.html) and [Studio](the-room-remembers/studio.html) use plain HTML, CSS, JavaScript and Web Audio. Python 3 serves local files. The Godot project here is an optional launcher. No package install, account or build step is required for the browser demo.

From the repository root, run the following for a private local session.

```sh
cd the-room-remembers
python3 -m http.server 8090 --bind 127.0.0.1
```

Open `http://127.0.0.1:8090/` and choose **Enter room**. Walk with a pointer, touch or arrow keys. Open `/studio.html` on the same server to choose local files.

- The chair, window, amplifier and worktable offer four perspectives on one stereo recording. Stem mode positions two to four synchronized sources. [The audio engine](the-room-remembers/js/audio-engine.js) uses one clock so movement changes the mix while sources stay in time.
- [Walks](the-room-remembers/js/walks.js) store up to 90 seconds of timed positions and a room version. Replay follows that path. A walk contains no recorded microphone audio.
- Studio can load MP3s, edit positions and treatments, and export a standalone room. **Exports can include recordings.** Keep them outside Git. See the [original guide](the-room-remembers/README.md) and [interaction details](the-room-remembers/MECHANICS.md).

## Music and future work

The canonical library is on **PHOTOX** at `/// BRICE FRILLICI ARTIST / COVER ALBUM / ///MP3S` (Finder location). Select it locally. Keep recordings, masters and media exports off GitHub.

### Play PHOTOX MP3s in desktop PINKY

1. Connect PHOTOX. Open `interface-belongs-to-room/project.godot` with Godot 4.4 or later and press **F5**.
2. PINKY tries the PHOTOX location on macOS. If needed, press **O** or drop the **folder** onto the player. Select the folder containing the MP3s directly. PINKY remembers the path in its local settings. Use **O** again to rescan after changing files or reconnecting the drive.
3. Press **L** to open the track list. Select a song, use **Space** to pause or resume, and press **V** to cycle through visual modes.

Each MP3 is read on selection. No WAV, conversion, bake or upload is required. PINKY matches the track slug, original filename stem or displayed title, ignoring case, punctuation and leading track numbers. For example, `01 The Air That I Breathe.MP3` matches `air-that-i-breathe`. Only files directly in the selected folder are indexed. Unrelated files are ignored.

If a track has no match or multiple matches, the marquee explains why it stopped. Choose a folder with one matching MP3 per track. **CHECK MP3 LENGTH** means the recording differs from the baked duration by more than one second. Playback continues with the original visual timing. Verify the take and start offset, since even equal-length recordings can differ.

For one session only, launch from the PINKY directory with `godot -- --library "/absolute/path/to/MP3S"`. The folder stays outside the project. The two prototypes remain independent.

## Checks

Run each block from the repository root. Browser tests need Chrome or Chromium. Results go outside the project.

```sh
cd the-room-remembers
results=$(mktemp -d)
./run --self-test "$results/room.json"
./run --portrait --self-test "$results/portrait.json"
./run --studio-test "$results/studio.json"
```

```sh
cd interface-belongs-to-room
cargo test --locked -p ibr-core -p ibr-analyze
```

For Godot, use a disposable copy of the PINKY folder. The fidelity test writes `assets/text/fidelity.txt`. The original build used Godot 4.4.1. The filename test runs without recordings. For playback checks, set `MP3_DIR` to the absolute local library path.

```sh
godot --headless --import
godot --headless --script res://tools/test_mp3_library.gd
godot --headless --script res://tools/selftest.gd -- --library "$MP3_DIR"
godot --headless -- --library "$MP3_DIR" --self-test ../pinky-test.json
```
