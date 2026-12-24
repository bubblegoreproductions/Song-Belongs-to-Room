#!/bin/sh
# Bake every song in master/, then build all four targets.
#
#   sh tools/build_all.sh            (run from app/)
#
# GODOT and PYTHON can be set to override the defaults below.
set -e
cd "$(dirname "$0")/.."

GODOT="${GODOT:-$HOME/Library/Application Support/craft-anything/engines/godot/Godot_v4.4.1-stable.app/Contents/MacOS/Godot}"
if [ -z "$PYTHON" ]; then
  if [ -x analysis/.venv/bin/python ]; then PYTHON=analysis/.venv/bin/python
  elif [ -x "$HOME/Library/Caches/ibr-analysis-venv/bin/python" ]; then PYTHON="$HOME/Library/Caches/ibr-analysis-venv/bin/python"
  else PYTHON=python3; fi
fi

echo "== bake songs"
"$PYTHON" analysis/bake_all.py master .

echo "== import"
"$GODOT" --headless --path . --import >/dev/null 2>&1 || true

mkdir -p builds/macos builds/windows builds/linux builds/web/tracks
for target in "macOS|builds/macos/Pinky-macOS.zip" \
              "Windows|builds/windows/Pinky.exe" \
              "Linux|builds/linux/Pinky.x86_64" \
              "Web|builds/web/index.html"; do
  name="${target%%|*}"; out="${target#*|}"
  echo "== export $name -> $out"
  "$GODOT" --headless --path . --export-release "$name" "$out" >/dev/null 2>&1
done

# The browser build fetches each song from tracks/ beside index.html when it
# is first needed, so the page itself stays small.
echo "== copy songs for the web build"
for f in assets/tracks/*.ogg; do
  [ -e "$f" ] && cp "$f" builds/web/tracks/
done
# Songs no longer in the album move out of the upload folder.
for f in builds/web/tracks/*.ogg; do
  [ -e "assets/tracks/$(basename "$f")" ] && continue
  mkdir -p builds/retired-web-tracks
  mv "$f" builds/retired-web-tracks/
  echo "retired    $(basename "$f") from builds/web/tracks"
done

echo "done. Upload the whole builds/web folder (index.html and tracks/ together)."
