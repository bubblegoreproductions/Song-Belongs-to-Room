# PINKY public player

PINKY is the standalone cover-song player. The public site contains only index.html and the audio folder. Anyone with access can save the MP3s. Do not put the invitation, private exports, keys or preparation tool on the site.

## Prepare the album without another chat upload

Open PINKY-Prepare.html in desktop Chrome. Choose one unzipped folder.

- For PINKY-Listen-50.zip, choose the audio folder.
- For PINKY-Netlify-50.zip or a downloaded copy of its Netlify deployment, choose the folder containing room.bin and recording-0.bin through recording-49.bin. Select the matching PINKY-Invite-50.html locally. The tool checks the album and decrypts each file locally using the original invitation. It never sends the key or audio anywhere.

Review the track count and skipped titles. Click **Build & download ZIP**. Use **Save PINKY-Public.zip** if the automatic download is blocked. Use a fresh folder for extraction. Open index.html beside audio to check the tracks. For MP3 folders, blank selections are omitted from both the playlist and ZIP. Resolve ambiguous matches manually or leave them out. Encrypted imports and command-line ZIP builds still require the full catalog. Use the original archived folder if filenames have changed. Verify credits, order, sound and visual timing against the recordings before release.

## Serve and embed

For a local web test, run `python3 -m http.server 8080 --bind 127.0.0.1` inside the extracted public folder. Visit http://127.0.0.1:8080/ and press Play. Stop with Ctrl+C. Local links work only on your computer.

Once approved, use a separate static site with public HTTPS access, byte-range support for seeking and embedding allowed on your website. Publish only the extracted public folder. Keep the private project intact. Check playback while signed out, including on mobile. Copy player link shares the direct page. Replace the example address below with that same URL.

```html
<iframe title="PINKY by Brice Frillici" src="https://player.example/"
  width="100%" height="850" style="border:0" loading="lazy"></iframe>
```

To switch off, remove the website embed and restrict or unpublish the public site. Removing the embed alone leaves the direct link working. Restore the earlier website version and previous approved deployment to roll back. Downloads already saved cannot be recalled.

## Rebuild from source

From this web directory, run `python3 make_prepare.py /tmp/PINKY-Prepare.html` to create the offline preparation tool. Alternatively run `python3 build_public.py /tmp/PINKY-Public.zip --album /path/to/PINKY-Listen-50.zip`. Use fresh output names. Without --album, specify an HTML filename to build just the player. It expects audio files in the adjacent audio folder.

Run `python3 test_public.py` and `python3 test_prepare.py` with Python, cryptography, Playwright, Chromium and FFmpeg installed. The tests use synthetic fixtures. No AI or external audio service is required.
