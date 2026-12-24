// The gate supplies a non-exportable Web Crypto key only after unlocking.
const media = new Audio();
let loading = false, request, selection = 0, queued = false;
async function loadSong(j,run){
 const id=++selection;
 request?.abort();
 request=new AbortController();
 loading=true;queued=run;
 $('play').disabled=true;
 message='Opening recording…';status();
 try {
  const response=await fetch(rooms[j].asset,{signal:request.signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error();
  const data=new Uint8Array(await response.arrayBuffer());
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12),
    additionalData:new TextEncoder().encode(rooms[j].asset)},window.roomKey,data.subarray(12));
  if(id!==selection)return;
  loading=false;
  message='';$('play').disabled=false;
  url=URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));
  audio=media;
  audio.volume=Number($('vol').value)**2;audio.muted=$('mute').textContent==='Unmute';
  audio.onloadedmetadata=()=>{
   if(!isFinite(audio.duration))return;
   $('seek').max=audio.duration;
   if(Math.abs(audio.duration-rooms[j].duration)>1)message='Recording duration differs from the original room timing.';
   status();
  };
  audio.onerror=()=>{message='This recording could not be decoded. Choose another track.';pause()};
  audio.onended=advance;
  audio.src=url;
  if(queued)play();else status();
 }catch(e){
  if(id!==selection)return;
  loading=false;queued=false;$('play').disabled=false;
  message='Recording unavailable. Press Play to retry.';status();
 }
}
