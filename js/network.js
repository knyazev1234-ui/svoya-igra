// Ведущий определяет порядок по моменту получения. Телефон показывает только подтверждённое состояние.
const mobile = isBuzzerModeActive();
const links = new Map();
let peer, uplink, teamKeys, retryTimer, startedAt;
let pending = false, phoneReady = false, answerShown = false;
let lastReply = 0;

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
}

function newRoom() {
  buzzerState.room = generateRoomCode();
  teamKeys = Array.from({length:12}, randomKey);
}

function updateSyncStatusLabel() {
  if (mobile) return updateMobileBuzzerUI();
  document.getElementById('qrSyncStatus').textContent = lastLinkStatus + ' · Телефонов: ' + links.size;
  state.teams.forEach((team,i) => {
    const el = document.getElementById('presence'+i);
    if (!el) return;
    const count = [...links.values()].filter(info => info.idx === i).length;
    el.textContent = count ? '🟢 На связи · ' + count : 'Ждём подключения';
  });
}

function send(link, data) {
  if (!link?.open) return false;
  try { link.send(data); return true; }
  catch { return false; }
}

function snapshot(link) {
  send(link, {type:'state', state:buzzerState, teams:getCompactRoster()});
}

function syncTeamsRosterToPeers() {
  if (mobile) return;
  for (const [link, info] of links) {
    if (!state.teams[info.idx]) link.close();
    else snapshot(link);
  }
  updateSyncStatusLabel();
}

function acceptPhone(link) {
  const idx = teamKeys.indexOf(link.metadata?.key);
  if (idx < 0 || !state.teams[idx] || link.metadata.team !== idx) {
    link.on('open', () => link.close());
    return;
  }
  const info = {idx, seen:Date.now()};
  link.on('open', () => {
    links.set(link,info);
    snapshot(link);
    updateSyncStatusLabel();
  });
  const remove = () => { links.delete(link); updateSyncStatusLabel(); };
  link.on('close',remove);
  link.on('error',remove);
  link.on('data', msg => {
    if (!links.has(link) || !state.teams[idx]) return;
    info.seen = Date.now();
    if (msg?.type === 'ping') return send(link,{type:'pong'});
    if (msg?.type === 'reaction' && typeof msg.emoji === 'string') {
      handleIncomingReaction({teamIdx:idx, emoji:msg.emoji.slice(0,8), reactionId:randomKey()});
    }
    if (msg?.type !== 'press') return;
    if (buzzerState.isOpen && msg.round === buzzerState.round && isQuestionReadyForBuzz()) {
      recordTeamPress(idx, String(msg.name || '').slice(0,40));
    }
    snapshot(link);
  });
}

function canPress() {
  const i = getCurrentMobileTeamIdx();
  return phoneReady && !pending && buzzerState.isOpen && !buzzerState.wrongTeams.includes(i)
    && !buzzerState.presses.some(p => p.teamIdx === i);
}

function sendPress(name) {
  if (!canPress()) return;
  pendingRound = buzzerState.round;
  pending = send(uplink,{type:'press',round:buzzerState.round,name});
  if (!pending) return retry();
  updateMobileBuzzerUI();
}

function sendReaction(emoji) {
  if (phoneReady) send(uplink,{type:'reaction',emoji});
}

function connectPhone(client, id) {
  const link = uplink = client.connect(id, {
    reliable:true, serialization:'json',
    metadata:{team:getCurrentMobileTeamIdx(), key:location.hash.slice(1)}
  });
  const lost = () => { if (link === uplink) retry(); };
  link.on('close',lost);
  link.on('error',lost);
  link.on('data', msg => {
    if (link !== uplink) return;
    lastReply = Date.now();
    if (msg?.type !== 'state' || msg.state?.room !== buzzerState.room) return;
    buzzerState = msg.state;
    rosterCache = msg.teams;
    phoneReady = true;
    if (!buzzerState.isOpen || buzzerState.presses.some(p=>p.teamIdx===getCurrentMobileTeamIdx())
        || buzzerState.round !== pendingRound) pending = false;
    lastLinkStatus = '🟢 На связи';
    updateMobileBuzzerUI();
  });
}

let pendingRound;
function stopNetwork() {
  clearTimeout(retryTimer);
  const old = peer;
  peer = uplink = null;
  phoneReady = pending = false;
  links.clear();
  old?.destroy();
}

function retry() {
  stopNetwork();
  lastLinkStatus = 'Нет связи. Повторяем подключение… Проверьте сеть и QR-код.';
  updateSyncStatusLabel();
  retryTimer = setTimeout(initRoomStream,2500);
}

function initRoomStream() {
  if (peer) return;
  if (!mobile && !teamKeys) {
    newRoom();
    return; // Начинаем сетевой обмен при первом открытии QR.
  }
  if (mobile && (!/^[a-f0-9]{32}$/.test(location.hash.slice(1)) || !/^[A-Z2-9]{6}$/.test(getQueryParam('room')))) {
    lastLinkStatus = 'Откройте свежий QR-код ведущего';
    return updateSyncStatusLabel();
  }
  if (!window.Peer || !window.RTCPeerConnection) {
    lastLinkStatus = 'WebRTC недоступен. Откройте сайт в Chrome или Safari.';
    return updateSyncStatusLabel();
  }
  startedAt = Date.now();
  const id = 'quiz24-' + buzzerState.room;
  const client = peer = new Peer(mobile ? 'player-'+randomKey() : id, {secure:true});
  client.on('open', () => {
    if (client !== peer) return;
    if (mobile) {
      if (!uplink) connectPhone(client,id);
    } else {
      lastLinkStatus = '🟢 Комната готова';
      updateSyncStatusLabel();
    }
  });
  client.on('connection', link => {
    if (client === peer && !mobile) acceptPhone(link);
    else link.close();
  });
  client.on('error', err => {
    if (peer !== client || err.type === 'webrtc') return;
    if (mobile && !phoneReady) return retry();
    if (!mobile && err.type === 'unavailable-id') return regenerateRoomCode();
    if (!client.open || (mobile && !phoneReady)) retry();
  });
  client.on('disconnected', () => {
    if (peer !== client) return;
    if (!mobile) {
      lastLinkStatus = 'Восстанавливаем подключение…';
      updateSyncStatusLabel();
    }
    startedAt = Date.now();
    setTimeout(() => {
      if (client === peer && client.disconnected && !client.destroyed) client.reconnect();
    },1800);
  });
}

setInterval(() => {
  if (!peer) return;
  const now = Date.now();
  if (mobile && phoneReady) {
    if (now-lastReply > 9500 || !send(uplink,{type:'ping'})) retry();
    return;
  }
  if ((mobile || !peer.open) && now-startedAt > 18000) return retry();
  for (const [link,info] of links) {
    if (now-info.seen > 13000) { links.delete(link); link.close(); updateSyncStatusLabel(); }
  }
}, 2500);
document.addEventListener('visibilitychange', () => {
  if (mobile && !document.hidden && phoneReady && Date.now()-lastReply > 9500) retry();
});


