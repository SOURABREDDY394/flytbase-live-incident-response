import {playFeed as playWhep} from './live-whep.js';
// The simulator uses bundled footage. Connected feeds use the original WHEP player.
export function playFeed(url, video, onConnection) {
  if(!url.startsWith('/media/')) return playWhep(url,video,onConnection);
  const playing = () => onConnection('playing');
  const error = () => onConnection('unavailable');
  video.addEventListener('playing', playing);
  video.addEventListener('error', error);
  onConnection('connecting');
  video.src = url;
  void video.play().catch(error);
  return () => {
    video.removeEventListener('playing', playing);
    video.removeEventListener('error', error);
    video.pause(); video.removeAttribute('src'); video.load();
  };
}
