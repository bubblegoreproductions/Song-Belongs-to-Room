# THE ROOM REMEMBERS

An interactive music work by Brice Frillici for the project *Song Belongs To Room*.

A visitor stands in one room just after a recording session. The chair holds the voice, the amplifier the guitar, the pencil and tin on the worktable the rhythm, and a sustained tone drifts in through the open window. Walking changes what the song puts in focus. A visitor can record a 90-second walk, and someone else can replay it.

The room is a plain browser app: HTML, CSS and JavaScript with the Web Audio API, with no build step, no accounts and no paid services. Nothing is processed on a server.

---

## Public game

[Play The Room Remembers](https://the-room-remembers.bricefrillici.chatgpt.site/) in a browser. Choose **Enter room** to start the music. **Share** sends the room. **Record a walk** followed by **Stop** and **Save & share** lets a listener send the route they took. The game records movement only and never asks for a microphone.

Paste this into a website's custom HTML block.

```html
<iframe title="The Room Remembers" width="100%" height="740" style="display:block;width:100%;border:0" loading="lazy" allow="autoplay; clipboard-write; web-share" src="https://the-room-remembers.bricefrillici.chatgpt.site/"></iframe>
```

The public release uses the room's built-in four-part composition and illustration. Studio and PINKY stay separate. Website visitors can still copy a walk link or download a walk when embedded storage is disabled.

### Release, backup and rollback

- Run `node --test tools/check-public.cjs` with Node 20 or newer, then `python3 tools/public-room.py /tmp/room-release` using a fresh output directory. This creates the public `dist/` files, a single HTML copy, the iframe snippet and an independent embed. It does not publish anything.
- If a site blocks external frames, paste the contents of `The-Room-Remembers-self-contained-embed.txt` into a custom HTML block that allows scripts and `srcdoc`. That copy runs independently. It links shared walks back to the public game. Save or download a walk before closing a sandboxed frame.
- The hosted release is managed in Sites under **The Room Remembers**. GitHub changes do not automatically update the published game. Change the site's public audience to owner only to stop public access. Remove any embed from the parent website separately, especially a self-contained copy.
- To roll back later releases, publish the previous working version in Sites and restore any previous self-contained embed. The first public build is version 1. To undo the first release, set access to owner only and remove the website embed.

## 1. Open it on your Mac (macOS Sequoia)

**Easiest:** in Finder, open the `app` folder and double-click **Open The Room.command**.
A Terminal window opens and your browser shows the room. Leave that window open while you use the room. Close it to stop.

> The first time, macOS may say it can't verify the file. If so, go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. macOS may also offer to install the "command line developer tools", which provide `python3`; accept that once.

**Or with Terminal:**

```
cd ~/Desktop/"The Room Remembers"/app
./run serve
```

Then open these addresses:

- The room: <http://localhost:8080/>
- The Studio, your private editor: <http://localhost:8080/studio.html>

Use Safari, Chrome, Firefox or Edge. You can also open `index.html` straight from Finder to see the demo room, but your own audio needs the launcher.

## 2. Open the preview on your iPhone over home Wi-Fi

1. Start the room on the Mac (step 1). Terminal prints a line like
   `On your iPhone:   http://192.168.1.23:8080/`
2. If macOS asks whether Python may accept incoming connections, click **Allow**.
3. Make sure the iPhone is on the **same Wi-Fi** as the Mac. Open that address in Safari.
4. Tap **Enter room**. On iOS 17 or later, the sound plays even with the silent switch on. On older iOS, flip the switch off.

That address is private to your home network. It is **not** a public link, and the room never presents it as one.

## 3. Bring in your music (Studio)

Open <http://localhost:8080/studio.html>.

**Library.** Click **Choose music folder…** and pick your MP3 folder. The Studio reads file names, plus MP3 tags where they exist. A song is decoded only when you use it. Nothing is uploaded, and your files are never changed. Search by file name, title, artist or album. If folder picking isn't available, use **Choose files…**, which accepts one or many files.

**Stereo master mode (one finished MP3 or WAV).** On a song, click **Build around this song**. The room can be played straight away. The four listening positions transform the *whole recording*:

- **Chair:** the original stereo mix at its original balance.
- **Window:** heard from the next room.
- **Amplifier:** narrower and forward in the midrange.
- **Worktable:** a close, hard reflection.

Each treatment is level-matched to the original automatically. You can adjust its **Treatment amount** and **Trim**, or move its position with **Place on picture**. **Bypass** plays the untouched original wherever you stand. **Audition here** jumps the listener to a position.

**Stem mode (2–4 files from one Logic session).** Click **Stems**, then use the four sound cards. For each one:

1. Select the card.
2. In the library, click **Assign to …** on the file you want. **Add as new stem** creates another card.
3. Name the sound, name the object it belongs to, and set its **Level**, **Audible range**, **Full level within**, **At the far wall** (fade to silence, or stay faintly audible) and **Stereo placement**.

All stems start together on one clock. A distant stem keeps playing in sync, and nothing is stretched. Each file's length is shown, and a stem that is shorter than the others is flagged. **Alignment check** plays every stem at equal level without the room, so you can hear whether they line up. Optionally, **Set as reference** on a finished master lets you switch between the room and that master with **Hear reference master**. The reference never plays on top of the stems and is never exported.

**Listening in the editor.** Click the picture to walk the listener, or Shift-click to jump. Press play. **Place sound** moves the selected sound, **Floor** lets you drag the walkable floor's corners, and **Use listener spot as starting position** sets where visitors begin.

**Details.** Fill in the title, artist, release or project, credits (one per line, `Role: Name`), a cover image and an optional Spotify track link. The credits show that link as "Hear the original on Spotify". All playback still comes from your own files.

**Save version** stores a numbered revision. It includes the artwork size, sound assignments, mix settings and starting position. Every room has a short **room version** code, and walks remember the version they were recorded in.

**If files go missing.** Browsers forget folder access when a page closes. When that happens, a banner lists the missing files. Choose the folder or the files again and they relink by name and size. Your layout, assignments and walks are kept.

### Replacing the demo sounds without code

Assign your files to the four sound cards in the Studio, then export. The exported room plays your recordings. (Advanced: `room.json` lists each sound's file. A `"media": {"src": "audio/voice.mp3"}` entry points a sound at a file next to the page.)

## 4. Replace the artwork

In the Studio under **Room details → Room image**, click **Replace…** and choose a photograph or artwork. Any size works, and its proportions are kept. Then use **Floor** to drag the floor corners onto your picture, and **Place sound** to put each sound on its object. Positions are stored as fractions of the picture, so they stay put on any screen. **Use demo room** brings the illustration back.

## 5. Export and host a room

1. In the Studio, click **Export room…**. You'll see the exact list of files and their combined size before anything is packed. Only this room's audio and artwork are included, never the rest of your folder.
2. To publish a short excerpt instead of the full song, tick **Publish only an excerpt** first and set From and To. The excerpt is cut as a WAV file at export. Your originals stay untouched.
3. Click **Download .zip** and unzip it.
4. To check it on your Mac, double-click **Open room on this Mac.command** inside the unzipped folder.
5. To publish, upload the whole unzipped folder to any static web host: for example Netlify Drop (drag the folder onto app.netlify.com/drop), GitHub Pages, Cloudflare Pages, or your own web space. This exports a separate room. It leaves the hosted game unchanged.

Once the room has a real public `https://` address, **Share** on a saved walk gives you a link. The recipient opens it, taps **Play**, and hears the walk. Short walks fit in a link; for long ones the room offers a downloadable walk file instead. The recipient also needs the matching room. If the room has been revised since a walk was recorded, the walk is flagged as belonging to a different version instead of playing silently against different music.

## 6. Using the room

- **Walk:** click or tap the floor; drag to keep walking; or use the arrow keys or WASD. The **Walk to** buttons move you toward each named object.
- **Pause:** press Space or the play button. If the phone interrupts the audio, the song position is kept and you tap to resume.
- **Record a walk:** after a 3-2-1 countdown, the take starts at the top of the song. It stops at Stop, at the end of the song, or at 90 seconds, whichever comes first. Pausing pauses the take too.
- **After a take:** Name, Replay, Save & share and Record another. **Replay** lists saved walks and can open a walk file. The route can be shown or hidden.
- **Settings:** reduced motion, sound labels, and showing the route.

## 7. Tests

These run automatically in headless Chrome on the Mac:

```
./run --self-test result.json          # the public room: enter, walk, keys, record, pause, stop, replay, share link, version mismatch, 90 s limit, HUD, layout
./run --self-test result.json --portrait   # the same in a phone-sized window
./run --studio-test studio.json        # Studio + export: indexing, search, stereo master, bypass, stems, one clock, relink, export only selected media, excerpt; then opens the exported room fresh and replays a walk; then removes one audio file and checks it is reported
./run --screenshot shot.png [--portrait]
```

Still needs a physical iPhone 12:

- Real touch dragging with a thumb.
- Safari's audio interruptions (phone calls, Control Centre, locking the screen) and tapping to resume.
- The silent switch.
- Sound on the phone speaker.
- Smoothness over home Wi-Fi.

## 8. What's where

| Path | What it is |
|---|---|
| `index.html`, `css/room.css`, `js/player.js` | the public room |
| `studio.html`, `css/studio.css`, `js/studio.js`, `js/files.js` | the Studio |
| `js/core.js` | shared numbers, mix law, room versions |
| `js/audio-engine.js` | Web Audio: one clock, stems, the four stereo-master treatments |
| `js/room-view.js` | drawing the room, walking |
| `js/walks.js` | recording, walk files, share links |
| `js/demo-composition.js` | the four original demo layers (credited as "Demo composition") |
| `room.json` / `room.js` | the demo room's manifest (the same data twice) |
| `media/room-demo.svg` | the original demo illustration |
| `MECHANICS.md`, `mechanics.json` | every number that shapes how it plays |
| `tools/rr.py`, `run`, `Open The Room.command` | launcher and tests (Python 3, no installs) |
| `project.godot`, `launcher/` | a small desktop launcher used by the Craft Anything checks; not needed to run the room |
