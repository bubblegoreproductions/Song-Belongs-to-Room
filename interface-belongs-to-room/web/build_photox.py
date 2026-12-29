"""Generate the 47-song player for the original PHOTOX directory layout."""
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED
from build_public import render

OMITTED = {'if', 'just-checkin-in', 'the-end-of-the-end'}
ORIGINALS = {
    'air-that-i-breathe': 'The Air That I Breathe',
    'is-it-because-i-m-black': "Is it Because I'm Black?",
}


def photox():
    page, _ = render()
    start = page.index('const rooms=') + len('const rooms=')
    rooms, end = json.JSONDecoder().raw_decode(page, start)
    album = [r for r in rooms if r['slug'] not in OMITTED]
    assert len(album) == 47
    for r in album:
        filename = ORIGINALS.get(r['slug'], r['file'])
        alternatives = [filename, r['file'], filename.replace('?', ''), r['title']]
        r['paths'] = list(dict.fromkeys(name+'.mp3' for name in alternatives if '/' not in name))
    data = json.dumps(album, separators=(',', ':')).replace('<', r'\u003c')
    return page[:start] + data + page[end:]


if __name__ == '__main__':
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    html = photox()
    with (folder/'index.html').open('x', encoding='utf8') as out:
        out.write(html)
    with ZipFile(folder/'PINKY-47.zip', 'x', ZIP_DEFLATED) as z:
        z.writestr('index.html',html)
