"""Create a fresh Netlify Drop archive and separate owner-only link maker."""
import base64
import os
import sys
import zipfile
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

root = Path(sys.argv[1])
key = AESGCM.generate_key(bit_length=256)
iv = os.urandom(12)
payload = AESGCM(key).encrypt(iv, (root / 'PINKY.html').read_bytes(), None)
style = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>PINKY · Private listening room</title>
<style>body{background:#101011;color:#eee;margin:14vh auto;width:min(90%,540px);font:17px/1.6 system-ui}
h1{font:bold 48px monospace;letter-spacing:.12em;margin:0}span{color:#ff68b0}
button,input,textarea{font:16px monospace;padding:14px;box-sizing:border-box;border:1px solid #666;background:#222;color:white;width:100%}
button{cursor:pointer;background:#ff68b0;color:#181118;font-weight:bold;border:0;margin:12px 0}
textarea{height:114px;overflow-wrap:anywhere}</style><body><h1>PINKY<span>.</span></h1>"""
gate = style + """
<p id="status">This room is private. Open the full invitation link from the artist.</p>
<script>
async function enter(){
 const secret=location.hash.slice(1);
 if(!secret)return;
 history.replaceState(null,'',location.pathname);
 try{
  const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const raw=decode(secret.replace(/-/g,'+').replace(/_/g,'/'));
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const data=decode('CIPHERTEXT');
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12)},key,data.slice(12));
  document.open();document.write(new TextDecoder().decode(clear));document.close();
 }catch{
  document.getElementById('status').textContent='Unable to open this invitation. Check the complete link or ask for a new one.';
 }
}
enter();
</script></body></html>""".replace('CIPHERTEXT',base64.b64encode(iv+payload).decode())
headers = """/*
  Cache-Control: no-store
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow, noarchive
  X-Content-Type-Options: nosniff
  Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob:; img-src data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'
"""
with zipfile.ZipFile(root / 'PINKY-Netlify.zip','x',zipfile.ZIP_DEFLATED) as archive:
    archive.writestr('index.html',gate)
    archive.writestr('_headers',headers)
owner = style + r"""
<h2>Make your invitation link</h2>
<p>Keep this file private. Unzip PINKY-Netlify.zip and drag only the folder containing index.html and _headers to <a style="color:#ff68b0" href="https://app.netlify.com/drop" target="_blank" rel="noopener noreferrer">Netlify Drop</a>.</p>
<label>Paste your new Netlify site address
<input type="url" placeholder="https://your-site.netlify.app" id="site"></label>
<button id="make">Make invitation link</button>
<p id="msg" role="status"></p>
<textarea id="link" readonly hidden aria-label="Invitation URL"></textarea>
<button id="copy" hidden>Copy link</button>
<p>Anyone with the full link can enter and forward it. Refreshing locks the page again. Visitors can explore all 50 tracks visually and open matching local MP3s. No recordings are included.</p>
<script>
const link=document.querySelector('#link'),msg=document.querySelector('#msg'),copy=document.querySelector('#copy');
document.querySelector('#make').onclick=()=>{
 link.hidden=copy.hidden=true;
 try{
  const url=new URL(document.querySelector('#site').value.trim());
  if(!/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(url.origin)||url.pathname!=='/'||url.username||url.password)throw Error();
  link.value=url.origin+'/#INVITE_KEY';
  link.hidden=copy.hidden=false;link.select();
  msg.textContent='Send this complete link only to your guests.';
 }catch{msg.textContent='Use the https://…netlify.app address for your PINKY site.'}
};
copy.onclick=async()=>{
 link.select();
 try{await navigator.clipboard.writeText(link.value);msg.textContent='Copied. Share only with your guests.'}
 catch{msg.textContent='Press Command+C on Mac or Ctrl+C on Windows to copy.'}
};
</script></body></html>""".replace('INVITE_KEY',base64.urlsafe_b64encode(key).decode().rstrip('='))
with (root / 'PINKY-Invite.html').open('x') as f:
    f.write(owner)
