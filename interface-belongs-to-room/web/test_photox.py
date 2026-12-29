"""Test direct folder playback with silent media under the photographed filenames."""
import json
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import subprocess
from playwright.sync_api import sync_playwright
from test_public import Handler
from build_photox import photox


def test_photox():
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp)
        html = photox()
        (root/'index.html').write_text(html)
        tracks = json.JSONDecoder().raw_decode(html.split('const rooms=')[1])[0]
        sample = subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i',
            'anullsrc=r=44100:cl=mono','-t','2','-f','mp3','-'])
        for song in tracks:
            (root/song['paths'][0]).write_bytes(sample)
        assert len(list(root.glob('*.mp3'))) == 47
        http = ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=tmp))
        Thread(target=http.serve_forever,daemon=True).start()
        try:
            browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
            tab=browser.new_page()
            tab.set_default_timeout(3500)
            errors=[]
            tab.on('pageerror',lambda err: errors.append(str(err)))
            tab.goto(f'http://127.0.0.1:{http.server_port}/')
            assert tab.locator('.row').count()==47
            for i,song in enumerate(tracks):
                tab.locator('.row').nth(i).evaluate('(el)=>el.click()')
                tab.wait_for_function('i=>index===i && audio.currentTime>0 && state==="Playing"',arg=i)
                assert tab.evaluate('decodeURIComponent(audio.currentSrc.split("/").pop())')==song['paths'][0]
            assert not errors,errors
            browser.close()
        finally:
            http.shutdown()
            http.server_close()


if __name__=='__main__':
    test_photox()
    print('47 of 47 tracks played')
