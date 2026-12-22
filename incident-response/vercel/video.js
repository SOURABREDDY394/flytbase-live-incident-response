// The hosted preview uses bundled sample footage. The local application uses WHEP.
export function playFeed(url, video, onConnection) {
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
