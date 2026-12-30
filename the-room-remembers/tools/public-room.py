"""Build only the public game and a portable website embed. No external services."""
from base64 import b64encode
from html import escape
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://the-room-remembers.bricefrillici.chatgpt.site/'
FILES = ['index.html', 'room.js', 'room.json', 'css/room.css', 'media/room-demo.svg'] + [
    'js/' + name + '.js' for name in ('core', 'demo-composition', 'audio-engine', 'room-view', 'walks', 'player')
]
FRAME = ('<iframe title="The Room Remembers" width="100%" height="740" '
         'style="display:block;width:100%;border:0" loading="lazy" '
         'allow="autoplay; clipboard-write; web-share"')


def public_files():
    files = {name: (ROOT / name).read_text(encoding='utf8') for name in FILES}
    room = json.loads(files['room.json'])
    if (room['composition'] != 'demo-composition-1' or
            room['artwork']['room']['src'] != 'media/room-demo.svg' or
            any(not s.get('media', {}).get('demo') for s in room['sources'])):
        raise ValueError('This export is only for the original four-part room.')
    files['js/player.js'] = ''.join(
        line for line in files['js/player.js'].splitlines(keepends=True)
        if not any(marker in line for marker in ("params.has('selftest')", 'function loadScript(src)', 'const params = new URLSearchParams(location.search);')))
    return files


def standalone(files):
    # The in-page app is the complete published room, even in an about:srcdoc frame.
    files = files.copy()
    room = json.loads(files['room.json'])
    art = b64encode(files['media/room-demo.svg'].encode()).decode()
    room['artwork']['room']['src'] = 'data:image/svg+xml;base64,' + art
    files['room.js'] = 'window.RR_ROOM=' + json.dumps(room).replace('<', r'\u003c') + ';'
    player = files['js/player.js']
    player = player.replace('location.origin + location.pathname', json.dumps(URL))
    player = player.replace('RR.isPublicLocation()', 'true')
    player = player.replace('if (/^https?:$/.test(location.protocol)) {', 'if (!window.RR_ROOM) {')
    files['js/player.js'] = player
    page = files['index.html'].replace('<link rel="stylesheet" href="css/room.css">',
                                       '<style>' + files['css/room.css'] + '</style>')
    def inline(match):
        script = files[match.group(1)]
        if '</script' in script.lower():
            raise ValueError('Unexpected inline script terminator')
        return '<script>' + script + '</script>'
    return re.sub(r'<script src="([^"]+)"></script>', inline, page)


def build(out):
    files = public_files()
    page = standalone(files)
    frame = FRAME + ' src="' + URL + '"></iframe>\n'
    # No permission to read the parent website or its cookies. Walk links and
    # downloads work even when the frame cannot persist local browser storage.
    embedded = (FRAME + ' sandbox="allow-scripts allow-downloads" srcdoc="' +
                escape(page, quote=True) + '"></iframe>\n')
    for path, data in files.items():
        dest = out / 'dist' / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(data, encoding='utf8')
    for suffix, data in [('.html', page), ('-embed.txt', frame), ('-self-contained-embed.txt', embedded)]:
        (out / ('The-Room-Remembers' + suffix)).write_text(data, encoding='utf8')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 tools/public-room.py NEW_OUTPUT_DIRECTORY')
    target = Path(sys.argv[1])
    target.mkdir(parents=True, exist_ok=False)
    build(target)
