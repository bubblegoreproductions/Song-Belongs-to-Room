# PINKY web listener

## 50-track release

The web catalog combines 31 original rooms with 19 sets of onset and decay data in `additional-rooms.json`, ordered by slug. The desktop catalog remains unchanged. The earlier Air That I Breathe upload was used for its closer duration match. No recordings or live keys are tracked.

Run `python3 release.py /path/to/audio /path/to/new-output` using Python 3 and the cryptography package. Supply one MP3 per track named by its slug, as in the audio folder of the offline copy. Each build uses a fresh key. Keep the matching invitation file private.

- **PINKY-Netlify-50.zip** is the only deployment archive. Extract it into a clean folder and upload that folder to Netlify. The site serves encrypted content behind a public landing page.
- **PINKY-Invite-50.html** contains the key. Open it locally and enter the Netlify address to generate a listening link. Anyone with that complete link can listen, copy or share it.
- **PINKY-Listen-50.zip** is an unencrypted local copy. Unzip and open PINKY.html beside the audio directory.
- **PINKY-Preview.html** embeds one full recording for local testing. Keep it off public hosts.

## Private listening with hosted MP3s

Run `python3 make_studio.py /path/outside/repository/PINKY-Artist.html` from this directory. The resulting standalone owner tool runs in a modern desktop browser. It reads selected files locally and requires no Netlify credentials.

1. Select the authorized recordings on PHOTOX. Review every filename and track assignment. Only the selected matches will appear in the player.
2. Build the site and save the ZIP and private key separately. Each build creates a fresh random key. Keep the key and master files outside the deployment and Git.
3. Extract the ZIP to a new empty folder and deploy only that folder to Netlify. It contains a public locked page, headers, and encrypted binary files. The player and each recording use AES-GCM with an independent random IV and the asset path as associated data.
4. Enter the site address in the artist tool. If reopening later, restore the corresponding key file. Test the full link in a private browser window and press Play. Test the plain URL separately. Each selected song downloads in full before playback.

Access follows the link, not a named identity. Guests can copy or forward it. The hosting provider serves the page and must be trusted. A rebuild does not revoke earlier downloads or immutable Netlify deploy URLs. Keep separate, verified backups of the original recordings and project files.

## Visual-only package with visitor-supplied audio

This optional browser edition uses the combined album titles and baked onsets for a 15 fps canvas rendering of Rings, Strings and Drift. It runs silently unless the visitor chooses matching MP3s on their device. Audio uses browser object URLs. The page makes no audio requests and stores no files. The Godot desktop app and The Room Remembers are separate.

From this directory, with Python 3 and the cryptography package installed, build into a fresh private folder outside the checkout.

```sh
out=$(mktemp -d)
python3 build.py "$out/PINKY.html"
python3 package_site.py "$out"
echo "$out"
```

- PINKY.html is a standalone, **unlocked** local preview. Keep it off the host.
- PINKY-Netlify.zip contains only the locked page and Netlify headers. Extract it into its own folder. Use only that folder with Netlify Drop.
- PINKY-Invite.html is the **private owner file**. Keep it off the host and out of Git. Open it locally and enter the site URL to make the invitation.

The public shell contains an AES-GCM encrypted listener. Access depends on possession of the complete invitation URL. Its random key is in the fragment, which browsers omit from HTTP requests. The page clears the fragment after opening. Refreshing requires reopening the invitation. Anyone with the full URL can forward it or save the unlocked listener. This does not provide individual accounts, per-person revocation or control over copies. For a new key, rebuild, replace the deployment, retire any accessible older deployments and issue a fresh link.
