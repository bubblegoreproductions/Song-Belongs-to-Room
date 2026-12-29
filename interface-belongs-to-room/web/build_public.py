"""Make the public player or package it with a verified offline album."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent


def render():
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'catalog.html'
        subprocess.run([sys.executable, HERE / 'build.py', path], check=True)
        page = path.read_text()
    tracks = json.JSONDecoder().raw_decode(page.split('const rooms=', 1)[1])[0]
    # Share the original artwork, renderer and track list with the local edition.
    def splice(start, end, replacement):
        nonlocal page
        a = page.index(start)
        page = page[:a] + replacement + page[page.index(end, a):]

    splice('<title>', '</title>', '<title>PINKY · Brice Frillici')
    splice('<div class="tag">', '</div></header>', '<div class="tag">Brice Frillici<br>Cover songs · Vol. 1')
    splice('<button id="choose"', '</div></section>', '')
    splice('<p id="notice"', '<details', '''<div class="actions"><p id="notice" role="status"></p>
<button id="share">Copy player link</button><input id="address" readonly hidden aria-label="Player link"></div>
''')
    splice('<footer>', '</main>', '')
    splice('const local=new Map();', 'function seed', '')
    splice('function status()', 'function tick()', (HERE / 'public.js').read_text())
    splice(' if(!audio&&playing&&t>=', " $('seek').value=t", '')
    page = page.replace('Visual preview', 'Ready').replace('</style>',
        (HERE / 'public.css').read_text() + '</style>')
    return page, ['audio/' + track['slug'] + '.mp3' for track in tracks]


def package(source, output, page, names):
    with zipfile.ZipFile(source) as archive:
        matches = {}
        for info in archive.infolist():
            if info.filename.startswith('__MACOSX/'):
                continue
            name = '/'.join(info.filename.split('/')[-2:])
            if name in names:
                if name in matches:
                    raise ValueError('Duplicate recording: ' + name)
                if not info.file_size:
                    raise ValueError('Empty recording: ' + name)
                matches[name] = info
        missing = set(names) - matches.keys()
        if missing:
            raise ValueError('Missing recordings: ' + ', '.join(sorted(missing)))
        with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
            staged = Path(tmp) / 'site.zip'
            with zipfile.ZipFile(staged, 'x') as site:
                site.writestr('index.html', page)
                for name in names:
                    with archive.open(matches[name]) as src, site.open(name, 'w') as dst:
                        shutil.copyfileobj(src, dst)
            output.hardlink_to(staged)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('--album', type=Path, help='PINKY-Listen-50.zip')
    args = parser.parse_args()
    page, names = render()
    if args.album:
        if args.output.resolve().is_relative_to(HERE.parents[1]) or args.output.suffix != '.zip':
            parser.error('Choose a fresh .zip outside the repository.')
        package(args.album, args.output, page, names)
        print('Packaged', len(names), 'recordings')
    else:
        with args.output.open('x', encoding='utf-8') as out:
            out.write(page)
        print('Player only. Put beside the offline audio/ folder.')
