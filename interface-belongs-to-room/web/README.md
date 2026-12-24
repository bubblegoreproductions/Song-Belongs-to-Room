# PINKY web listener

This optional browser edition uses the original album order, titles and baked onsets for a 15 fps canvas rendering of Rings, Strings and Drift. It runs silently unless the visitor chooses matching MP3s on their device. Audio uses browser object URLs. The page makes no audio requests and stores no files. The Godot desktop app and The Room Remembers are separate.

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
