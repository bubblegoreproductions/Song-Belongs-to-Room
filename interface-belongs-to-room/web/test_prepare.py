"""Check both supported export paths with synthetic fixtures."""
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from build_public import HERE, render
from make_prepare import prepare


def test_prepare():
    player, names = render()
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp)
        tool = root/'prepare.html'
        tool.write_text(prepare())
        audio = root/'audio'
        audio.mkdir()
        for name in names:
            (root/name).write_bytes(name.encode())
        out = root/'out'
        subprocess.run([sys.executable,HERE/'release.py',audio,out], check=True)
        encrypted = root/'encrypted'
        with zipfile.ZipFile(out/'PINKY-Netlify-50.zip') as z:
            z.extractall(encrypted)
        browser = pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
        tab = browser.new_page()
        tab.set_default_timeout(5000)
        tab.on('pageerror',lambda e:print(str(e)[:150]))
        tab.route('https://localhost/',lambda r:r.fulfill(content_type='text/html',body=tool.read_text()))
        tab.goto('https://localhost/')
        tab.click('#make')
        assert 'Choose' in tab.inner_text('#status')
        for source in (encrypted,audio):
            tab.set_input_files('#album',source)
            if source==encrypted:
                tab.click('#make')
                tab.wait_for_selector("#make:enabled")
                tab.set_input_files('#invite',out/'PINKY-Invite-50.html')
            tab.click('#make')
            tab.wait_for_selector("#make:enabled")
            assert tab.is_visible('#save'),tab.inner_text('#status')
            with tab.expect_download() as download:
                tab.click('#save')
            with zipfile.ZipFile(download.value.path()) as z:
                assert z.namelist()==['index.html',*names]
                assert z.read('index.html')==player.encode()
                assert all(z.read(name)==name.encode() for name in names)
        browser.close()


if __name__=='__main__':
    test_prepare()
    print('Offline and encrypted album tests passed')
