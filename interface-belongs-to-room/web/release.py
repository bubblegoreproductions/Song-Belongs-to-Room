"""Package the private Netlify site and a local listening copy outside Git."""
import base64
import json
import os
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

here = Path(__file__).resolve().parent
audio, out = (Path(arg).resolve() for arg in sys.argv[1:])
if out.is_relative_to(here.parents[1]):
    raise SystemExit("Use an output folder outside the checkout.")
out.mkdir(exist_ok=True, parents=True)
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / 'artist.html'
    subprocess.run([sys.executable, here/'make_studio.py', path], check=True)
    studio = path.read_text()
rooms = json.JSONDecoder().raw_decode(studio.split('const songs=',1)[1])[0]
player = base64.b64decode(studio.split("const player=decode('",1)[1].split("'")[0]).decode()
files = [audio / (room['slug'] + '.mp3') for room in rooms]
for f in files:
    if not f.is_file() or not f.stat().st_size:
        raise SystemExit(f'Missing {f.name}')

def page(template, tracks):
    payload = json.dumps(tracks, separators=(',', ':')).replace('<', r'\u003c')
    return template.replace('/*ROOM_DATA*/[]', payload).encode()

key = AESGCM.generate_key(bit_length=256)
cipher = AESGCM(key)
def seal(name, data):
    iv = os.urandom(12)
    return iv + cipher.encrypt(iv, data, name.encode())

secret = base64.urlsafe_b64encode(key).decode().rstrip('=')
owner = (here/'invitation.html').read_text().replace('PRIVATE_FRAGMENT', secret)
with (out/'PINKY-Invite-50.html').open('x') as handle:
    handle.write(owner)
with zipfile.ZipFile(out/'PINKY-Netlify-50.zip','x') as site:
    site.write(here/'gate.html','index.html')
    site.write(here/'_headers','_headers')
    for i,(room,f) in enumerate(zip(rooms,files)):
        name = room['asset'] = f'recording-{i}.bin'
        site.writestr(name,seal(name,f.read_bytes()))
    site.writestr('room.bin',seal('room.bin',page(player,rooms)))

# Direct file URLs work in Finder without a web server or a network request.
local = player[:player.index(' const response=await fetch')] + '  loading=false;message="";\n' + player[player.index("  message='';$('play').disabled=false;"):]
local = local.replace("url=URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));","url=rooms[j].asset;")
local = local.replace('URL.revokeObjectURL(url);','').replace('This listening link is private.', 'This copy plays locally.')
with zipfile.ZipFile(out/'PINKY-Listen-50.zip','x') as offline:
    for room,f in zip(rooms,files):
        room['asset']='audio/'+f.name
        offline.write(f,room['asset'])
    offline.writestr('PINKY.html',page(local,rooms))
preview = dict(rooms[0],asset='data:audio/mpeg;base64,'+base64.b64encode(files[0].read_bytes()).decode())
(out/'PINKY-Preview.html').write_bytes(page(local,[preview]))
print(len(rooms),'tracks', sum(r['duration'] for r in rooms),'seconds')
