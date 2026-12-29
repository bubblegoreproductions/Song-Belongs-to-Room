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
        for source, mismatch in [(encrypted,False),(audio,False),(audio,True)]:
            if mismatch:
                (audio/'if.mp3').rename(audio/'IF alternate mix.mp3')
                (audio/'unrelated.mp3').write_bytes(b'extra')
                (audio/'notes.txt').write_bytes(b'notes')
            tab.set_input_files('#album',source)
            if mismatch:
                tab.get_by_text('49 of 50 matched',exact=False).wait_for()
                assert '49 tracks' in tab.inner_text('#make')
                assert tab.locator('#song-if option').count()==3
                tab.select_option('#song-if',label='audio/IF alternate mix.mp3')
                assert tab.is_enabled('#make')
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
        # 52 entries, 50 MP3s, one genuinely different song.
        import json
        other=root/'PHOTOX'
        other.mkdir()
        for name in names:
            if name!='audio/if.mp3':
                (other/Path(name).name).write_bytes(name.encode())
        for name in ['notes.txt','.DS_Store']:
            (other/name).write_bytes(b'ignore')
        sample=subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i',
            'anoisesrc=duration=2','-f','mp3','-'])
        (other/'Neverending Spy.mp3').write_bytes(sample)
        tab.set_input_files('#album',other)
        tab.get_by_text('49 of 50 matched',exact=False).wait_for()
        tab.click('#replace button')
        tab.get_by_text('50 of 50 matched',exact=False).wait_for()
        tab.click('#make')
        tab.wait_for_selector('#make:enabled')
        assert tab.is_visible('#save'),tab.inner_text('#status')
        with tab.expect_download() as download:
            tab.click('#save')
        with zipfile.ZipFile(download.value.path()) as z:
            assert len(z.namelist())==51 and 'audio/if.mp3' not in z.namelist()
            assert z.read('audio/neverending-spy.mp3')==sample
            assert all(z.read(n)==n.encode() for n in names if n!='audio/if.mp3')
            html=z.read('index.html').decode()
            data=json.JSONDecoder().raw_decode(html.split('const rooms=')[1])[0]
            song=next(t for t in data if t['title']=='Neverending Spy')
            assert 1.9<song['duration']<2.2 and song['events'] and not song['writer']
            assert len(data)==50 and all(t['slug']!='if' for t in data)
        partial=root/'partial'
        partial.mkdir()
        skipped={'audio/if.mp3','audio/just-checkin-in.mp3','audio/the-end-of-the-end.mp3'}
        included=[n for n in names if n not in skipped]
        assert len(included)==47
        for name in included:
            (partial/Path(name).name).write_bytes(sample)
        (partial/'notes.txt').write_bytes(b'ignore')
        tab.set_input_files('#album',partial)
        tab.get_by_text('47 of 50 matched',exact=False).wait_for()
        assert '47 tracks' in tab.inner_text('#make')
        # Exercise real browser file writes with a private test directory in place of the OS picker.
        tab.evaluate('''async () => {
          const root=await navigator.storage.getDirectory();
          window.showDirectoryPicker=()=>root.getDirectoryHandle('PINKY-Public',{create:true});
        }''')
        tab.click('#folder')
        tab.get_by_text('Saved 47 tracks',exact=False).wait_for()
        result=tab.evaluate('''async () => {
          const dir=await window.showDirectoryPicker();
          const audio=await dir.getDirectoryHandle('audio');
          const names=[];
          for await(const f of audio.values()) names.push(['audio/'+f.name,(await f.getFile()).size]);
          return [names,(await (await dir.getFileHandle('index.html')).getFile()).size];
        }''')
        assert dict(result[0])=={n:len(sample) for n in included} and result[1]>10000
        tab.click('#folder')
        tab.get_by_text('This folder is not empty',exact=False).wait_for()
        with tab.expect_download() as download:
            tab.click('#make')
        assert download.value.suggested_filename=='PINKY-Public.zip'
        with zipfile.ZipFile(download.value.path()) as z:
            assert z.namelist()==['index.html',*included]
            assert z.testzip() is None
            html=z.read('index.html').decode()
            data=json.JSONDecoder().raw_decode(html.split('const rooms=')[1])[0]
            assert ['audio/'+r['slug']+'.mp3' for r in data]==included
            tab.route('https://localhost/album/',lambda r:r.fulfill(content_type='text/html',body=html))
            tab.route('**/audio/*.mp3',lambda r:r.fulfill(content_type='audio/mpeg',body=sample))
            tab.goto('https://localhost/album/')
            assert tab.locator('.row').count()==47
            tab.locator('.row').last.click()
            tab.wait_for_function('index===46 && audio.currentTime>0')
            tab.wait_for_function('index===0 && !playing')
        browser.close()


if __name__=='__main__':
    test_prepare()
    print('Offline and encrypted album tests passed')
