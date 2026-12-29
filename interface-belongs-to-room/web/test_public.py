"""End-to-end smoke test with silent audio. Requires Chromium, Playwright and ffmpeg."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import tempfile
import threading
import zipfile

from playwright.sync_api import sync_playwright
from build_public import package, render


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def test_public():
    page, names = render()
    assert len(names) == 50 and 'type="file"' not in page
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        album = root / 'samples.zip'
        output = root / 'site.zip'
        silent = subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i',
            'anullsrc=r=44100:cl=mono','-t','1.6','-f','mp3','-'])
        with zipfile.ZipFile(album, 'x') as z:
            z.writestr(names[0], silent)
        for expected in ('Missing', 'Duplicate'):
            try:
                package(album, output, page, names)
            except ValueError as error:
                assert expected in str(error) and not output.exists()
            else:
                raise AssertionError(expected)
            if expected == 'Missing':
                with zipfile.ZipFile(album, 'a') as z:
                    z.writestr('extra/'+names[0], silent)
        full = root / 'full.zip'
        with zipfile.ZipFile(full, 'x') as z:
            for name in names:
                z.writestr(name, silent)
            z.writestr('private.txt','exclude')
        package(full, output, page, names)
        site = root / 'site'
        with zipfile.ZipFile(output) as z:
            assert z.namelist() == ['index.html', *names]
            z.extractall(site)
        server = ThreadingHTTPServer(('127.0.0.1',0), partial(Handler,directory=str(site)))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}/'
        (site/'embed.html').write_text(f'<iframe width="320" height="740" src="{url}"></iframe>')
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
            tab = browser.new_page(permissions=['clipboard-read','clipboard-write'])
            tab.set_default_timeout(8000)
            errors = []
            tab.on('pageerror', lambda error: errors.append(str(error)))
            tab.goto(url)
            assert tab.locator('.row').count() == 50
            tab.click('#share')
            tab.wait_for_function("document.querySelector('#share').textContent==='Link copied'")
            assert tab.evaluate("navigator.clipboard.readText()") == url
            tab.click('#play')
            tab.wait_for_function('audio.currentTime>0.1')
            tab.click('#play')
            assert tab.evaluate('audio.paused')
            tab.click('#mute')
            assert tab.evaluate('audio.muted')
            tab.click('#field')
            assert tab.evaluate('mode===1')
            tab.click('#next')
            assert tab.evaluate('index===1')
            tab.route('**/'+names[1],lambda route:route.abort(),times=1)
            tab.click('#play')
            tab.wait_for_function("state==='Unavailable'")
            tab.click('#play')
            tab.wait_for_function('audio.currentTime>0.1')
            tab.wait_for_function('index===2 && audio.currentTime>0')
            tab.click('#stop')
            assert tab.evaluate('audio.paused && audio.currentTime===0')
            tab.goto(url.replace('127.0.0.1','localhost')+'embed.html')
            frame = tab.frames[1]
            frame.locator('.row').last.click()
            frame.wait_for_function('index===49 && audio.currentTime>0')
            assert frame.evaluate('document.documentElement.scrollWidth<=innerWidth')
            frame.wait_for_function('index===0 && !playing')
            assert not errors, errors
            browser.close()
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    test_public()
    print('Public player tests passed')
