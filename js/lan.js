// Loaded only by wifi.py. The team key is sent in the first frame, never in the URL.
function connectLAN(s) {
  if (s !== session) return;
  clearTimeout(s.retry);
  const ws = new WebSocket('ws://' + location.host + '/wifi');
  s.socket = ws;
  const current = () => s === session && s.socket === ws;
  s.watch = setTimeout(() => ws.close(), 4000);
  ws.onopen = () => {
    if (!current()) return ws.close();
    const auth = mobile ? {idx:getCurrentMobileTeamIdx(), key:location.hash.slice(1)} : {keys:teamKeys};
    ws.send(JSON.stringify({room:buzzerState.room, ...auth}));
  };
  ws.onmessage = event => {
    if (!current()) return;
    const packet = JSON.parse(event.data);
    if (packet.ready) {
      clearTimeout(s.watch);
      s.ready.add(ws);
      s.delay = 250;
      s.connectedAt = Date.now();
      if (mobile) hello();
      else syncTeamsRosterToPeers();
      status();
    } else if (packet.body && Number.isInteger(packet.idx)) {
      receive(packet.idx, packet.body, true);
    }
  };
  ws.onclose = () => {
    if (!current()) return;
    clearTimeout(s.watch);
    s.ready.delete(ws);
    phoneReady = false;
    pending = false;
    pendingPress = null;
    status();
    s.retry = setTimeout(() => connectLAN(s), s.delay || 250);
    s.delay = Math.min(2000, (s.delay || 250) * 2);
  };
}

function checkLAN(s) {
  if (s.socket?.readyState === WebSocket.CLOSED) connectLAN(s);
  else if (mobile && s.ready.size && Date.now()-Math.max(s.connectedAt,lastReply)>5000) {
    phoneReady = false;
    s.socket.close();
    s.ready.delete(s.socket);
    pending = false;
    pendingPress = null;
    connectLAN(s);
  }
}
