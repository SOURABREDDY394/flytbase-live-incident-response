const $=id=>document.getElementById(id);
const video=$('preview');
const cues=await (await fetch('/narration.json')).json();
let recorder, stream, mic, chunks=[], drawing=false, animation, objectUrl;
function cue() {
  const c=cues.find(x=>video.currentTime>=x.start&&video.currentTime<x.end)||cues.at(-1);
  $('cue-title').textContent=c.title; $('cue-text').textContent=c.text;
}
video.addEventListener('timeupdate',cue); cue();
const canvas=document.createElement('canvas'); canvas.width=1280; canvas.height=720;
const ctx=canvas.getContext('2d');
function draw() {
  if(!drawing) return;
  if(video.readyState>=2) ctx.drawImage(video,0,0,canvas.width,canvas.height);
  animation=requestAnimationFrame(draw);
}
function cleanup() {
  drawing=false; cancelAnimationFrame(animation);
  stream?.getTracks().forEach(t=>t.stop()); mic?.getTracks().forEach(t=>t.stop());
  $('begin').disabled=false; $('pause').disabled=true; $('finish').disabled=true;
  video.controls=true;
}
$('begin').onclick=async()=>{
  if(!window.MediaRecorder||!canvas.captureStream||!navigator.mediaDevices?.getUserMedia) {
    $('record-status').textContent='Recording requires a modern browser on localhost.'; return;
  }
  $('begin').disabled=true; $('download').hidden=true;
  try {
    mic=await navigator.mediaDevices.getUserMedia({audio:true});
    video.currentTime=0; video.controls=false; video.muted=true;
    drawing=true; draw(); stream=canvas.captureStream(30);
    const combined=new MediaStream([...stream.getVideoTracks(),...mic.getAudioTracks()]);
    const type=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
    recorder=new MediaRecorder(combined,type?{mimeType:type}:{});
    chunks=[];
    recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
    recorder.onstop=()=>{
      cleanup();
      if(objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl=URL.createObjectURL(new Blob(chunks,{type:recorder.mimeType||'video/webm'}));
      $('download').href=objectUrl; $('download').hidden=false;
      $('record-status').textContent='Recording ready. Download and review it.';
    };
    recorder.start(1000); await video.play();
    $('pause').disabled=false; $('finish').disabled=false; $('record-status').textContent='Recording your microphone…';
  } catch(e) {
    if(recorder&&recorder.state!=='inactive') recorder.stop();
    cleanup(); $('record-status').textContent='Microphone recording could not start. Check browser permission and try again.';
  }
};
$('pause').onclick=async()=>{
  if(recorder?.state==='recording') {
    recorder.pause(); video.pause(); $('pause').textContent='Resume'; $('record-status').textContent='Paused.';
  } else if(recorder?.state==='paused') {
    recorder.resume(); await video.play(); $('pause').textContent='Pause'; $('record-status').textContent='Recording your microphone…';
  }
};
function finish() { if(recorder&&recorder.state!=='inactive') { video.pause(); recorder.stop(); $('pause').textContent='Pause'; } }
$('finish').onclick=finish; video.addEventListener('ended',finish);
