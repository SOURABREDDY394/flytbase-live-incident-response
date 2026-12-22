const $=id=>document.getElementById(id), video=$('preview');
let sections=[],index=0,recorder,screen,mic,combined,chunks=[],objectUrl,timer,started=0,elapsed=0;
try {
  const text=await (await fetch('/artifacts/Loom-Walkthrough.txt')).text();
  sections=text.split(/(?=^\d+:\d+–\d+:\d+\s+\|)/m).slice(1).map(s=>{
    const [heading,...lines]=s.trim().split('\n');return {heading,text:lines.join('\n').trim()};
  });
} catch {}
function cue() {
  const s=sections[index];$('cue-count').textContent=s?`SECTION ${index+1} / ${sections.length}`:'SPEAKING GUIDE';
  $('cue-title').textContent=s?.heading.split('|').at(-1).trim()||'Guide unavailable';
  $('cue-text').textContent=s?.text||'Download the full script below.';
  $('previous').disabled=index===0;$('next').disabled=index>=sections.length-1;
}
$('previous').onclick=()=>{if(index>0)index--;cue();};
$('next').onclick=()=>{if(index<sections.length-1)index++;cue();};cue();
function stopTracks() {
  for(const stream of [screen,mic,combined]) stream?.getTracks().forEach(t=>t.stop());
  clearInterval(timer);screen=mic=combined=null;
}
function buttons(active) {
  $('begin').disabled=active;$('pause').disabled=!active;$('finish').disabled=!active;
}
function updateClock() {
  const seconds=Math.floor((elapsed+(recorder?.state==='recording'?performance.now()-started:0))/1000);
  $('record-status').textContent=`${recorder?.state==='paused'?'Paused':'Recording'} · ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} / 10:00`;
  if(seconds>=600&&recorder?.state!=='inactive') recorder.stop();
}
$('begin').onclick=async()=>{
  if(!navigator.mediaDevices?.getDisplayMedia||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder) {
    $('record-status').textContent='Screen recording requires a supported desktop browser on HTTPS or localhost.';return;
  }
  $('begin').disabled=true;$('download').hidden=true;
  try {
    screen=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:30},audio:false});
    mic=await navigator.mediaDevices.getUserMedia({audio:true});
    combined=new MediaStream([...screen.getVideoTracks(),...mic.getAudioTracks()]);
    const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
    recorder=new MediaRecorder(combined,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:2500000});
    chunks=[];elapsed=0;started=performance.now();video.srcObject=screen;video.controls=false;video.muted=true;void video.play();
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    recorder.onstop=()=>{
      video.srcObject=null;stopTracks();buttons(false);$('pause').textContent='Pause';
      if(objectUrl)URL.revokeObjectURL(objectUrl);
      objectUrl=URL.createObjectURL(new Blob(chunks,{type:recorder.mimeType||'video/webm'}));
      video.src=objectUrl;video.controls=true;video.muted=false;$('download').href=objectUrl;$('download').hidden=false;
      $('record-status').textContent='Recording ready. Review and download it.';
    };
    screen.getVideoTracks()[0].onended=()=>{if(recorder.state!=='inactive')recorder.stop();};
    recorder.start(1000);buttons(true);timer=setInterval(updateClock,500);updateClock();
  } catch {
    video.srcObject=null;stopTracks();buttons(false);
    $('record-status').textContent='Recording could not start. Check screen and microphone permissions, then try again.';
  }
};
$('pause').onclick=()=>{
  if(recorder?.state==='recording') {elapsed+=performance.now()-started;recorder.pause();$('pause').textContent='Resume';}
  else if(recorder?.state==='paused') {started=performance.now();recorder.resume();$('pause').textContent='Pause';}
  updateClock();
};
$('finish').onclick=()=>{if(recorder&&recorder.state!=='inactive')recorder.stop();};
