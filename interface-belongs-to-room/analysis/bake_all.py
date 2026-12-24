#!/usr/bin/env python3
"""Bake every song in a folder for the player. One command for the album.

    python bake_all.py [MASTER_DIR] [PROJECT_DIR]      (defaults: ../master ..)

For each WAV in MASTER_DIR (sorted by file name) it writes, inside the
project:

  assets/tracks/<slug>.tres   how the room rings (see analyze.py)
  assets/tracks/<slug>.ogg    the shipped audio, Ogg Vorbis q6 (192 kbps nominal)

<slug> is the file name made safe: "02 Wild Horses.wav" -> "02-wild-horses".

It keeps assets/text/tracks.txt, the track list you edit: one section per
song, in play order. A new WAV gets a new section at the end, with a title
taken from its file name; your edits to existing sections are kept. Move
sections to change the order.

It writes assets/tracks/baked.txt, the songs that exist right now. A song
whose WAV has been removed from MASTER_DIR drops out of the player.

Songs whose WAV hasn't changed since the last bake are skipped (use --force
to redo them all).
"""
import argparse
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import analyze  # noqa: E402

TRACKS_HEADER = """; The track list. One section per song, in play order; move whole
; sections to reorder. Each section belongs to the WAV named on its
; "file =" line; the [name] in brackets is tidied by bake_all.py. Leave a
; value empty and the player shows a magenta placeholder for it.
;
;   title       the song as it appears in the marquee and the track list
;   songwriter  the original songwriter credit
;   date        when it was recorded
;   room        where it was recorded
;   notes       one line of recording notes for the LINER page
;
; bake_all.py adds a section for each new WAV in master/.
"""

FIELDS = ["file", "title", "songwriter", "date", "room", "notes"]


def slug_of(stem):
    s = re.sub(r"[^a-z0-9]+", "-", stem.lower()).strip("-")
    return s or "track"


def title_of(stem):
    t = re.sub(r"^\d+[\s._-]*", "", stem).replace("_", " ").strip()
    return t or stem


def _duration(wav):
    import soundfile as sf
    return sf.info(wav).duration


def _audio_digest(path):
    """Hash of the decoded samples, so two files holding the same recording
    match even when their headers or metadata differ."""
    import hashlib
    import soundfile as sf
    h = hashlib.sha256()
    with sf.SoundFile(path) as fh:
        h.update(("%d/%d/" % (fh.samplerate, fh.channels)).encode())
        for block in fh.blocks(blocksize=1 << 18, dtype="int32"):
            h.update(block.tobytes())
    return h.hexdigest()


def _plain(text):
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def drop_duplicates(master_dir, wavs, sections):
    """Bake each recording once. Among copies of the same audio, keep the
    one whose file name matches its song title, then one that already has a
    section, then the first by name. Only files of equal length are
    compared, so this stays quick."""
    import soundfile as sf
    titles = {f.get("file", ""): f.get("title", "") for _, f in sections}
    known_files = set(titles)
    by_shape = {}
    for name in wavs:
        info = sf.info(os.path.join(master_dir, name))
        by_shape.setdefault((info.samplerate, info.channels, info.frames), []).append(name)
    skip = {}
    for names in by_shape.values():
        if len(names) < 2:
            continue
        groups = {}
        for name in names:
            groups.setdefault(_audio_digest(os.path.join(master_dir, name)), []).append(name)
        for same in groups.values():
            if len(same) < 2:
                continue
            def rank(n):
                stem = os.path.splitext(n)[0]
                return (_plain(stem) != _plain(titles.get(n, "")), n not in known_files, n.lower())
            same.sort(key=rank)
            for dup in same[1:]:
                skip[dup] = same[0]
                print("duplicate  %-28s is the same recording as %s, skipped" % (dup, same[0]))
    return [n for n in wavs if n not in skip], skip


def normalise_sections(sections):
    """Key every section by its WAV's slug (from its file = line) and merge
    sections that point at the same song: values already filled in win."""
    out = []
    index = {}
    for key, fields in sections:
        f = dict(fields)
        slug = slug_of(os.path.splitext(f["file"])[0]) if f.get("file") else slug_of(key)
        if slug in index:
            merged = out[index[slug]][1]
            for k, v in f.items():
                if not merged.get(k):
                    merged[k] = v
        else:
            index[slug] = len(out)
            out.append((slug, f))
    return out


def retire_stale(tracks_dir, keep):
    """Move baked files for songs that are no longer in the album out of the
    project's shipped assets (into assets/tracks_retired/, which no build
    includes)."""
    retired = os.path.join(os.path.dirname(tracks_dir), "tracks_retired")
    for name in sorted(os.listdir(tracks_dir)):
        stem, ext = os.path.splitext(name)
        if ext in (".tres", ".ogg") and stem not in keep:
            os.makedirs(retired, exist_ok=True)
            open(os.path.join(retired, ".gdignore"), "a").close()
            os.replace(os.path.join(tracks_dir, name), os.path.join(retired, name))
            imp = os.path.join(tracks_dir, name + ".import")
            if os.path.exists(imp):
                os.replace(imp, os.path.join(retired, name + ".import"))
            print("retired    %s (no longer in master/)" % name)


def read_tracks(path):
    """Ordered list of (slug, {field: value}) and the raw header text."""
    sections = []
    if not os.path.exists(path):
        return sections
    cur = None
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith(";"):
                continue
            m = re.match(r"^\[(.+)\]$", line)
            if m:
                cur = (m.group(1).strip(), {})
                sections.append(cur)
                continue
            if cur is not None and "=" in line:
                k, v = line.split("=", 1)
                cur[1][k.strip()] = v.strip()
    return sections


def write_tracks(path, sections):
    out = [TRACKS_HEADER]
    for slug, f in sections:
        out.append("[%s]" % slug)
        keys = FIELDS + [k for k in f if k not in FIELDS]
        for k in keys:
            out.append("%s = %s" % (k, f.get(k, "")))
        out.append("")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(out))


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description="Bake every WAV in a folder for the player.")
    ap.add_argument("master_dir", nargs="?", default=os.path.join(here, "..", "master"))
    ap.add_argument("project_dir", nargs="?", default=os.path.join(here, ".."))
    ap.add_argument("--force", action="store_true", help="re-bake songs even if unchanged")
    a = ap.parse_args()

    tracks_dir = os.path.join(a.project_dir, "assets", "tracks")
    text_path = os.path.join(a.project_dir, "assets", "text", "tracks.txt")
    os.makedirs(tracks_dir, exist_ok=True)

    wavs = sorted((f for f in os.listdir(a.master_dir)
                   if f.lower().endswith((".wav", ".wave")) and not f.startswith(".")),
                  key=lambda f: (f.lower(), f))
    if not wavs:
        print("no WAV files in %s" % a.master_dir)
        return 1

    sections = normalise_sections(read_tracks(text_path))
    known = {slug for slug, _ in sections}
    wavs, _dups = drop_duplicates(a.master_dir, wavs, sections)
    baked = []
    used = set()
    for name in wavs:
        stem = os.path.splitext(name)[0]
        slug = slug_of(stem)
        while slug in used:
            slug += "-2"
        used.add(slug)
        wav = os.path.join(a.master_dir, name)
        tres = os.path.join(tracks_dir, slug + ".tres")
        ogg = os.path.join(tracks_dir, slug + ".ogg")
        fresh = (os.path.exists(tres) and os.path.exists(ogg)
                 and os.path.getmtime(tres) >= os.path.getmtime(wav)
                 and os.path.getmtime(ogg) >= os.path.getmtime(wav))
        if fresh and not a.force:
            print("unchanged  %-28s -> %s" % (name, slug))
            secs = _duration(wav)
        else:
            info = analyze.bake(wav, tres, ogg, quiet=True)
            secs = info["duration"]
            print("baked      %-28s -> %s  %d:%02d  %d onsets  tau median %.2f s  %.0f kbps" % (
                name, slug, int(info["duration"]) // 60, int(info["duration"]) % 60,
                info["onsets"], info["tau"][1], info["kbps"]))
        baked.append((slug, secs))
        if slug not in known:
            sections.append((slug, {"file": name, "title": title_of(stem)}))
            known.add(slug)
            print("           new section [%s] added to assets/text/tracks.txt" % slug)
        else:
            for s, f in sections:
                if s == slug:
                    f["file"] = name

    write_tracks(text_path, sections)
    retire_stale(tracks_dir, {slug for slug, _ in baked})
    with open(os.path.join(tracks_dir, "baked.txt"), "w", encoding="utf-8") as fh:
        fh.write("; Written by analysis/bake_all.py: the songs that exist right now\n")
        fh.write("; and their lengths in seconds. Don't edit.\n")
        fh.write("".join("%s = %.2f\n" % (slug, secs) for slug, secs in baked))
    names = {slug for slug, _ in baked}
    order = [s for s, _ in sections if s in names]
    print("%d song(s) in play order: %s" % (len(order), ", ".join(order)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
