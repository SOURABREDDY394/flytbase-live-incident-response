// The Cockpit publishes WHEP URLs. Observe playback independently of the URL.
export function playFeed(url, video, onConnection) {
  let peer, timer, stopped = false;
  async function connect() {
    if (stopped) return;
    onConnection('connecting');
    try {
      peer = new RTCPeerConnection({ iceServers: [] });
      const current = peer;
      current.addTransceiver('video', { direction: 'recvonly' });
      current.ontrack = e => {
        if (stopped) return;
        video.srcObject = e.streams[0] || new MediaStream([e.track]);
        void video.play().catch(() => {});
        onConnection('playing');
      };
      current.onconnectionstatechange = () => {
        if (['failed', 'disconnected', 'closed'].includes(current.connectionState)) retry();
      };
      const offer = await current.createOffer();
      await current.setLocalDescription(offer);
      if (current.iceGatheringState !== 'complete') {
        await new Promise(resolve => {
          const finish = () => { clearTimeout(t); current.removeEventListener('icegatheringstatechange', check); resolve(); };
          const check = () => { if (current.iceGatheringState === 'complete') finish(); };
          const t = setTimeout(finish, 1500);
          current.addEventListener('icegatheringstatechange', check);
        });
      }
      if (stopped) return;
      const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/sdp' }, body: current.localDescription.sdp });
      if (!response.ok) throw new Error('Feed unavailable');
      await current.setRemoteDescription({ type: 'answer', sdp: await response.text() });
    } catch { retry(); }
  }
  function retry() {
    if (stopped || timer) return;
    if (peer) { peer.onconnectionstatechange = null; peer.close(); }
    onConnection('reconnecting');
    timer = setTimeout(() => { timer = null; void connect(); }, 2000);
  }
  void connect();
  return () => {
    stopped = true; clearTimeout(timer);
    if (peer) { peer.onconnectionstatechange = null; peer.close(); }
    video.srcObject = null;
  };
}
