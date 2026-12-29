// Reuse one media element so a single user gesture starts album playback.
audio = new Audio();
audio.preload = 'none';
audio.volume = Number($('vol').value)**2;
let state = 'Ready', attempt = 0, pathIndex = 0;
function status(){
 $('state').textContent=state;
 $('notice').textContent=message || (playing?'Select a track or switch visual modes.':'Press Play or choose a song.');
 $('symbol').setAttribute('d',playing?'M2 1h4v14H2zM10 1h4v14h-4z':'M3 1v14l12-7z');
 $('play').setAttribute('aria-label',playing?'Pause':'Play');
}
function now(){return audio.currentTime}
function pause(){
 ++attempt;audio.pause();playing=false;
 if(!audio.error){state='Paused';message=''}
 status();
}
function failed(){
 const paths=rooms[index].paths;
 if(paths && pathIndex+1<paths.length && playing){
  ++attempt;
  audio.src=encodeURIComponent(paths[++pathIndex]);
  play();
  return;
 }

 ++attempt;playing=false;state='Unavailable';
 message=paths?'Could not open '+paths[0]+'. Check that it is beside index.html.':'Could not load this song. Press Play to retry or choose another track.';
 status();
}
function play(){
 if(audio.error){
  if(rooms[index].paths){
   pathIndex=0;
   audio.src=encodeURIComponent(rooms[index].paths[0]);
  }else audio.load();
 }
 const token=++attempt;
 playing=true;state='Loading';message='';status();
 audio.play().catch(error=>{
  if(token!==attempt)return;
  if(error.name==='NotAllowedError'){
   pause();message='Tap Play to continue.';status();
  }else failed();
 });
}
function select(j,run){
 ++attempt;audio.pause();index=j;frame=-1;playing=false;state='Ready';message='';
 const r=rooms[j];
 $('count').textContent='Track '+pad(j+1)+' / '+rooms.length;
 $('title').textContent=r.title;$('writer').textContent=r.writer?'Written by '+r.writer:'';
 $('seek').max=r.duration;
 rows.forEach((b,i)=>b.setAttribute('aria-current',i===j));
 pathIndex=0;
 audio.src=r.paths?encodeURIComponent(r.paths[0]):'audio/'+r.slug+'.mp3';
 if(run)play();else status();
}
audio.onloadedmetadata=()=>{if(Number.isFinite(audio.duration))$('seek').max=audio.duration};
audio.onplaying=()=>{if(playing){state='Playing';status()}};
audio.onwaiting=()=>{if(playing){state='Loading';status()}};
audio.onpause=()=>{if(audio.paused&&!audio.ended&&playing&&!audio.error)pause()};
audio.onerror=()=>{if(audio.error)failed()};
audio.onended=()=>select((index+1)%rooms.length,index+1<rooms.length);
$('play').onclick=()=>playing?pause():play();
$('stop').onclick=()=>{pause();audio.currentTime=0};
$('prev').onclick=()=>select((index+rooms.length-1)%rooms.length,playing);
$('next').onclick=()=>select((index+1)%rooms.length,playing);
$('seek').oninput=e=>{audio.currentTime=+e.target.value};
$('vol').oninput=e=>{audio.volume=(+e.target.value)**2};
$('mute').onclick=()=>{audio.muted=!audio.muted;$('mute').textContent=audio.muted?'Unmute':'Mute'};
$('share').hidden=!/^https?:$/.test(location.protocol);
$('share').onclick=async()=>{
 const address=new URL(location.pathname,location.origin).href;
 try{
  await navigator.clipboard.writeText(address);
  $('share').textContent='Link copied';
  setTimeout(()=>$('share').textContent='Copy player link',2000);
 }catch{
  const input=$('address');
  input.value=address;input.hidden=false;input.select();
 }
};
