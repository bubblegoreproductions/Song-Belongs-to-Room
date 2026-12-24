"""Build the offline owner tool using only the site's visual data and templates."""
import base64
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

here = Path(__file__).resolve().parent
with TemporaryDirectory() as directory:
    folder = Path(directory)
    html = folder / 'PINKY.html'
    subprocess.run([sys.executable, here / 'build.py', html], check=True)
    page = html.read_text()
rooms = json.loads(page.split('const rooms=', 1)[1].split(';\nconst $=', 1)[0])
template = (here / 'listener.html').read_text()
def replace(start, end, new):
    global template
    a = template.index(start)
    b = template.index(end, a)
    template = template[:a] + new + template[b:]

replace('<button id="choose"', '\n</div></section>', '')
replace(" $('state').textContent=", " $('symbol').setAttribute", """
 $('state').textContent=loading?'Loading':playing?'Playing':'Private listening';
 $('notice').textContent=message||(playing?'Choose a visual mode or select another track.':'Press Play to listen.');
""")
replace(' if(local.has(j)){', "\n}\n$('play').onclick", ' loadSong(j,run);')
replace("$('choose').onclick", 'function tick()', (here / 'hosted.js').read_text())
template = (template.replace('Local MP3s stay on your device.', 'This listening link is private.')
            .replace('const local=new Map();', '')
            .replace("local.has(i)?'MP3':''", "''")
            .replace('function play(){', 'function play(){\n if(!audio){loadSong(index,true);return}')
            .replace('function seek(t){', 'function seek(t){\n if(!audio){queued=false;return}')
            .replace('Playback could not start. Try another MP3 or press Play again.', 'Tap Play to start audio in this browser.')
            .replace('Visual preview','Private listening'))
studio = (here/'studio.html').read_text()
for name, text in [('LISTENER',template), ('GATE',(here/'gate.html').read_text()),
                   ('HEADERS',(here/'_headers').read_text())]:
    studio=studio.replace('@@'+name+'@@', base64.b64encode(text.encode()).decode())
studio=studio.replace('/*TRACKS*/[]',json.dumps(rooms,separators=(',',':')).replace('<',r'\u003c'))
Path(sys.argv[1]).write_text(studio)
