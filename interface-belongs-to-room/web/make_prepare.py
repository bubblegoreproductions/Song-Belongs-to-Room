"""Create a self-contained local export tool with no embedded audio or keys."""
import base64
import sys
from pathlib import Path
from build_public import HERE, render


def prepare():
    page, _ = render()
    studio = (HERE / 'studio.html').read_text()
    archive = studio[studio.index('const crcTable='):studio.index('function offer(')]
    return ((HERE / 'prepare.html').read_text()
            .replace('@@PLAYER@@', base64.b64encode(page.encode()).decode())
            .replace('/*ARCHIVE*/', archive))


if __name__ == '__main__':
    with Path(sys.argv[1]).open('x', encoding='utf8') as handle:
        handle.write(prepare())
