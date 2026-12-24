"""Build a local edition of the listener from PINKY's active room resources."""
import configparser
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
assets = HERE.parent / 'assets'
tracks = configparser.ConfigParser(interpolation=None)
tracks.read(assets / 'text/tracks.txt', encoding='utf8')
rooms = assets / 'tracks'
active = {s.split('=')[0].strip() for s in (rooms / 'baked.txt').read_text().splitlines() if '=' in s}
songs = []
for slug in tracks.sections():
    if slug not in active:
        continue
    s = tracks[slug]
    raw = (rooms / (slug + '.tres')).read_text()
    fields = dict(re.findall(r'^(\w+) = (.+)$', raw, re.M))
    arrays = [[float(n) for n in fields['onset_' + k].split('(', 1)[1][:-1].split(',')]
              for k in ('time', 'strength', 'band', 'tau')]
    assert len(set(map(len, arrays))) == 1
    songs.append(dict(slug=slug, title=s['title'], file=Path(s['file']).stem, writer=s['songwriter'],
                      duration=float(fields['duration']), events=list(zip(*arrays))))
assert len(songs) == len(active) > 0
songs.extend(json.loads((HERE / 'additional-rooms.json').read_text()))
songs.sort(key=lambda s: s['slug'])
assert len({song['slug'] for song in songs}) == len(songs)
payload = json.dumps(songs, separators=(',', ':')).replace('<', r'\u003c')
page = (HERE / 'listener.html').read_text().replace('/*ROOM_DATA*/[]', payload)
Path(sys.argv[1]).write_text(page)
