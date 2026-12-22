// Ведущий определяет порядок по моменту получения. Телефон показывает только подтверждённое состояние.
const mobile = isBuzzerModeActive();
const links = new Map();
let teamKeys, session, revision = 0, pendingPress;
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

// Два независимых канала. Код комнаты виден брокеру, ключ команды остаётся в QR.
const brokers = ['wss://broker.emqx.io:8084/mqtt','wss://broker.hivemq.com:8884/mqtt'];
const device = randomKey();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let loadingMqtt;
function loadMqtt() {
  if (window.mqtt) return Promise.resolve();
  if (!loadingMqtt) loadingMqtt = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = 'js/mqtt.min.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return loadingMqtt;
}

function status() {
  if (!session) return;
  const online = session.ready.size > 0;
  if (!online) phoneReady = false;
  lastLinkStatus = !online ? (Date.now()-session.start < 8500 ? 'Соединяемся…' :
    'Сеть не отвечает. Попробуйте другую сеть или отключите VPN.') :
    !mobile ? '🟢 Комната готова · QR v2' : phoneReady ? '🟢 На связи · QR v2' :
    'Сеть доступна. Ждём ведущего. Проверьте код комнаты.';
  updateSyncStatusLabel();
  if (mobile && !phoneReady) document.getElementById('mbPressBtn').textContent =
    online ? 'ЖДЁМ ВЕДУЩЕГО' : 'ПОДКЛЮЧЕНИЕ…';
}

function stopNetwork() {
  const old = session;
  session = null;
  phoneReady = pending = false;
  pendingPress = null;
  links.clear();
  old?.clients.forEach(c => c.end(true));
}

async function publish(idx, body) {
  const s = session;
  if (!s?.ready.size || !s.keys[idx]) return;
  const topic = s.base + idx + (mobile ? '/up' : '/down');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify(body));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(topic)},s.keys[idx],bytes);
  const packet = new Uint8Array(12+ciphertext.byteLength);
  packet.set(iv);
  packet.set(new Uint8Array(ciphertext),12);
  if (session === s) for (const c of s.ready) if (c.connected) c.publish(topic,packet);
}

function snapshot(idx) {
  publish(idx,{type:'state',rev:++revision,state:buzzerState,teams:getCompactRoster()});
}
function syncTeamsRosterToPeers() {
  if (mobile) return;
  for (const idx of new Set([...links.values()].map(l=>l.idx))) snapshot(idx);
  updateSyncStatusLabel();
}

function canPress() {
  const i = getCurrentMobileTeamIdx();
  return phoneReady && !pending && buzzerState.isOpen && !buzzerState.wrongTeams.includes(i)
    && !buzzerState.presses.some(p=>p.teamIdx===i);
}
function sendPress(name) {
  if (!canPress()) return;
  pending = true;
  pendingPress = {type:'press',device,round:buzzerState.round,name,started:Date.now()};
  publish(getCurrentMobileTeamIdx(),pendingPress);
  updateMobileBuzzerUI();
}
function sendReaction(emoji) {
  if (phoneReady) publish(getCurrentMobileTeamIdx(),{type:'reaction',device,emoji,id:randomKey()});
}
function hello() {
  publish(getCurrentMobileTeamIdx(),{type:'hello',device});
}

function receive(idx,msg) {
  if (mobile) {
    if (msg.type !== 'state' || msg.state?.room !== buzzerState.room || msg.rev <= revision) return;
    revision = msg.rev;
    lastReply = Date.now();
    buzzerState = msg.state;
    rosterCache = msg.teams;
    phoneReady = !!rosterCache[idx];
    if (!buzzerState.isOpen || buzzerState.round !== pendingPress?.round ||
        buzzerState.presses.some(p=>p.teamIdx===idx) || buzzerState.wrongTeams.includes(idx)) {
      pendingPress = null;
      pending = false;
    }
    status();
    return;
  }
  if (!state.teams[idx] || !/^[a-f0-9]{32}$/.test(msg.device)) return;
  const id = idx+'-'+msg.device;
  const prev = links.get(id);
  const now = Date.now();
  if (msg.type === 'hello') {
    if (prev && now-prev.seen < 1000) return;
    links.set(id,{idx,seen:now});
    updateSyncStatusLabel();
    snapshot(idx);
  } else if (prev && msg.type === 'reaction' && typeof msg.emoji === 'string') {
    handleIncomingReaction({teamIdx:idx,emoji:msg.emoji.slice(0,8),reactionId:msg.id});
  } else if (prev && msg.type === 'press' && buzzerState.isOpen &&
             msg.round === buzzerState.round && isQuestionReadyForBuzz()) {
    if (buzzerState.presses.some(p=>p.teamIdx===idx)) return;
    recordTeamPress(idx,String(msg.name||'').slice(0,40));
  }
}

async function decodePacket(s,topic,bytes) {
  if (session !== s || bytes.length < 29 || bytes.length > 65536) return;
  const idx = Number(topic.slice(s.base.length).split('/')[0]);
  if (!s.keys[idx] || topic !== s.base+idx+(mobile?'/down':'/up')) return;
  const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),
    additionalData:encoder.encode(topic)},s.keys[idx],bytes.subarray(12));
  if (session === s) receive(idx,JSON.parse(decoder.decode(data)));
}

function connectBroker(s,url) {
  const c = mqtt.connect(url,{connectTimeout:8000,reconnectPeriod:3500,keepalive:15,
    resubscribe:false,queueQoSZero:false,clientId:'si'+randomKey().slice(0,20)});
  s.clients.push(c);
  c.on('connect',()=>{
    c.subscribe(s.base+(mobile?getCurrentMobileTeamIdx()+'/down':'+/up'),(err,grants)=>{
      if (s!==session || err || !c.connected || grants?.[0]?.qos===128) return;
      s.ready.add(c);
      if (mobile) hello();
      status();
    });
  });
  c.on('message',(topic,data,packet)=>{
    if (packet.retain) return;
    // Расшифровываем в порядке доставки, даже при одновременных нажатиях.
    s.queue = s.queue.then(()=>decodePacket(s,topic,data)).catch(()=>{});
  });
  c.on('error',e=>console.warn('QR',e.message));
  c.on('close',()=>{s.ready.delete(c);if (session===s) status();});
}

async function initRoomStream() {
  if (session) return;
  if (!mobile && !teamKeys) { newRoom(); return; }
  if (mobile && (!/^[a-f0-9]{32}$/.test(location.hash.slice(1)) || !/^[A-Z2-9]{6}$/.test(getQueryParam('room')))) {
    lastLinkStatus = 'Ссылка неполная. Откройте свежий QR в Chrome или Safari.';
    return updateSyncStatusLabel();
  }
  const s = session = {clients:[],ready:new Set(),keys:[],queue:Promise.resolve(),
    base:'si-v2/'+buzzerState.room+'/',start:Date.now()};
  status();
  try {
    await loadMqtt();
    const keys = mobile ? {[getCurrentMobileTeamIdx()]:location.hash.slice(1)} : teamKeys;
    for (const [i,key] of Object.entries(keys)) {
      const raw = Uint8Array.from(key.match(/../g),pair=>parseInt(pair,16));
      s.keys[i] = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
    }
    if (s===session) brokers.forEach(url=>connectBroker(s,url));
  } catch {
    if (session!==s) return;
    stopNetwork();
    loadingMqtt = null;
    lastLinkStatus='Ошибка загрузки QR v2. Откройте HTTPS-сайт и обновите страницу.';
    updateSyncStatusLabel();
  }
}

setInterval(()=>{
  if (!session) return;
  const now = Date.now();
  if (mobile) {
    if (now-lastReply>9500) phoneReady=false;
    hello();
    if (pending && phoneReady && now-pendingPress.started<8000) publish(getCurrentMobileTeamIdx(),pendingPress);
    else if (pending) {pending=false;pendingPress=null;}
  } else {
    for (const [id,info] of links) if (now-info.seen>12000) links.delete(id);
  }
  status();
},3000);
document.addEventListener('visibilitychange',()=>{
  if (mobile && !document.hidden && session) {
    if (Date.now()-lastReply>9500) phoneReady=false;
    hello();
    status();
  }
});
