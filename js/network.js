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
  teamKeys = Array.from({length:MAX_TEAMS}, randomKey);
}

function updateTeamSignal(i) {
  const phones = [...links.values()].filter(p=>p.idx===i);
  const levels = ['Нет связи','Слабая связь','Есть задержка','Хорошая связь'];
  const colors = ['⚪','🔴','🟡','🟢'];
  const now = Date.now();
  function quality(p) {
    const age = now-p.seen;
    if (age>9500) return 0;
    if (age>5000 || p.rtt>600) return 1;
    return p.rtt==null || p.rtt>200 || age>3500 ? 2 : 3;
  }
  const level = Math.max(0,...phones.map(quality));
  const stats = phones.map(p=>{
    const q = quality(p);
    return colors[q]+' '+levels[q]+' · '+(p.http?'HTTPS':p.cloud?'Cloudflare':p.direct?'WebRTC':'сервер')+
      (p.rtt==null?'':' · '+p.rtt+' мс');
  }).join(' / ') || 'Нет подключённых телефонов';
  const el=document.getElementById('presence'+i);
  if (el) el.textContent=stats;
  const dot=document.getElementById('signal'+i);
  if (dot) {
    dot.dataset.level=String(level);
    dot.title=stats;
    dot.setAttribute('aria-label',stats);
  }
}

function updateSyncStatusLabel() {
  if (mobile) return updateMobileBuzzerUI();
  const live = [...links.values()].filter(p=>Date.now()-p.seen<=9500).length;
  document.getElementById('qrSyncStatus').textContent = lastLinkStatus + ' · Телефонов: ' + live;
  state.teams.forEach((team,i)=>updateTeamSignal(i));
}

// Два независимых канала. Код комнаты виден брокеру, ключ команды остаётся в QR.
const brokers = ['wss://broker.emqx.io:8084/mqtt','wss://broker.hivemq.com:8884/mqtt'];
const device = randomKey();
// Sequence belongs to the device, including manual reconnects in this tab.
let helloSequence = 0;
const httpsOnly = mobile && getQueryParam('transport')==='https';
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
  const online = Date.now()-lastReply<3500 || Date.now()-session.httpAt<9000 || session.cloudReady || session.ready.size > 0 || session.channels.size > 0 || (!mobile && session.peer?.open);
  const route = Date.now()-session.cloudAt < 4500 ? 'Cloudflare' : Date.now()-session.httpAt<6500 ? 'HTTPS' : Date.now()-session.directAt < 7000 ? 'WebRTC' : 'сервер';
  const timing = session.rtt == null ? '' : ' · ' + session.rtt + ' мс туда и обратно';
  if (!online) phoneReady = false;
  lastLinkStatus = !online ? (Date.now()-session.start < 8500 ? 'Соединяемся…' :
    'Сеть не отвечает. Попробуйте другую сеть или отключите VPN.') :
    !mobile ? '🟢 Комната готова · QR v6'+(session.cloudReady?' · Cloudflare':'') : phoneReady ? '🟢 На связи · QR v6 · ' + route + timing :
    Date.now()-(lastReply || session.start)>8000 ?
      'Нет ответа от ведущего. Сверьте код комнаты и QR своей команды. Переподключаемся…' :
      'Ждём ответа ведущего…';
  updateSyncStatusLabel();
  const reconnect=document.getElementById('mbReconnect');
  if (mobile && reconnect) reconnect.hidden=phoneReady || Date.now()-session.start<4500;
  if (mobile && !phoneReady) document.getElementById('mbPressBtn').textContent =
    online ? 'ЖДЁМ ВЕДУЩЕГО' : 'ПОДКЛЮЧЕНИЕ…';
  if (mobile && phoneReady && waitingForStart()) {
    document.getElementById('mbPressBtn').textContent = 'ПРИГОТОВЬТЕСЬ';
    document.getElementById('mbStatusBox').textContent = lastLinkStatus;
  }
}

function reconnectPhone() {
  if (!mobile || phoneReady) return;
  stopNetwork();
  initRoomStream();
}

function stopNetwork() {
  if (mobile) { showAnimePhone(null); showEggPhone(null); showWildPhone(null); }
  const old = session;
  session = null;
  phoneReady = pending = false;
  clearPendingPress();
  lastReply = 0;
  links.clear();
  clearTimeout(old?.timer);
  clearTimeout(old?.probeTimer);
  clearInterval(old?.cloudWatch);
  clearTimeout(old?.cloudRetry);
  old?.stopHttp?.();
  old?.cloud?.close();
  old?.peer?.destroy();
  old?.clients.forEach(c => c.end(true));
}

async function publish(idx, body) {
  const s = session;
  if (!s || !s.keys[idx]) return;
  const topic = s.base + idx + (mobile ? '/up' : '/down');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify(body));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(topic)},s.keys[idx],bytes);
  const packet = new Uint8Array(12+ciphertext.byteLength);
  packet.set(iv);
  packet.set(new Uint8Array(ciphertext),12);
  if (session !== s) return;
  if (body.type==='press' && (body!==pendingPress || Date.now()-body.started>=4500)) return;
  s.sendHttp?.(idx,packet);
  if (s.cloudReady && s.cloud?.readyState===1 && s.cloud.bufferedAmount<131072) {
    const frame=new Uint8Array(packet.length+1);
    frame[0]=idx;
    frame.set(packet,1);
    try {
      s.cloud.send(frame.buffer);
      // Send via every live route immediately. The host accepts each team once per round.
    } catch { s.cloud.close(); }
  }
  for (const [channel,team] of s.channels) {
    if (team===idx && channel.open) {
      try { channel.send(packet.buffer); } catch { channel.close(); }
    }
  }
  for (const c of s.ready) if (c.connected) {
    try { c.publish(topic,packet); } catch (e) { console.warn('QR',e.message); }
  }
}

// Монотонные часы ведущего. Телефоны оценивают смещение по короткому обмену с ним.
function waitingForStart() {
  return buzzerState.isOpen && session?.unlockAt > performance.now();
}
function snapshot(idx,echo) {
  publish(idx,{type:'state',echo,rev:++revision,hostNow:performance.now(),opensAt:session?.opensAt,wild:wildRound?.view(idx),eggs:eggDuel?.view(idx),anime:animeDuel?.view(idx),state:buzzerState,teams:getCompactRoster()});
}
function syncTeamsRosterToPeers() {
  if (mobile) return;
  if (session && session.round !== buzzerState.round) {
    session.round = buzzerState.round;
    const teams = new Set([...links.values()].map(l=>l.idx));
    const maxRtt = Math.max(0,...[...links.values()].map(l=>l.direct ? l.rtt??0 : Math.max(400,...l.recent)));
    // Не задерживаем быстрые локальные раунды. Для разных сетей ждём не более 450 мс.
    const lead = teams.size>1 && maxRtt>60 ? Math.min(450,Math.ceil(maxRtt*0.65)+45) : 0;
    session.opensAt = buzzerState.isOpen ? performance.now()+lead : 0;
    if (buzzerState.isOpen) {
      const current=session, round=buzzerState.round;
      setTimeout(()=>{
        if(session===current && buzzerState.round===round && buzzerState.isOpen)
          for(const idx of teams) snapshot(idx);
      },350);
    }
  }
  for (const idx of new Set([...links.values()].map(l=>l.idx))) snapshot(idx);
  updateSyncStatusLabel();
}

function canPress() {
  const i = getCurrentMobileTeamIdx();
  return phoneReady && !waitingForStart() && !pending && buzzerState.isOpen && !buzzerState.wrongTeams.includes(i)
    && !buzzerState.presses.some(p=>p.teamIdx===i);
}
let pressTimer, lastAttempt;
function clearPendingPress() {
  clearTimeout(pressTimer);
  pendingPress=null;
  pending=false;
}
function retryPress() {
  const request=pendingPress;
  if (!request) return;
  const idx=getCurrentMobileTeamIdx();
  const age=Date.now()-request.started;
  if (age<0 || age>=4500 || request.round!==buzzerState.round || !buzzerState.isOpen ||
      buzzerState.presses.some(p=>p.teamIdx===idx) || buzzerState.wrongTeams.includes(idx)) {
    clearPendingPress();
    updateMobileBuzzerUI();
    return;
  }
  if (age>=1200 && session?.initialized && (!phoneReady || Date.now()-lastReply>2300)) {
    recoverRoutes(session);
  }
  if (phoneReady && Date.now()-lastAttempt>=90) {
    lastAttempt=Date.now();
    publish(idx,request);
  }
}
function sendPress(name) {
  if (!canPress()) return;
  pending = true;
  pendingPress = {type:'press',device,round:buzzerState.round,name,started:Date.now()};
  const request = pendingPress;
  lastAttempt=-Infinity;
  const times=[0,220,650,1200,1800,2400,3000,3500,3900,4200,4400,4500];
  function attempt() {
    if (pendingPress!==request) return;
    retryPress();
    const age=Date.now()-request.started;
    const next=times.find(t=>t>age);
    if (pendingPress===request) pressTimer=setTimeout(attempt,Math.max(1,(next??4500)-age));
  }
  attempt();
  updateMobileBuzzerUI();
}
function sendReaction(emoji, id = randomKey()) {
  if (phoneReady) publish(getCurrentMobileTeamIdx(),{type:'reaction',device,emoji,id});
}
function hello() {
  publish(getCurrentMobileTeamIdx(),{type:'hello',wildBid:true,animeDuel:true,movies:true,device,seq:++helloSequence,
    sent:performance.now(),rtt:session.rtt});
}

function receive(idx,msg,direct,cloud,http) {
  if (mobile) {
    if (msg.type !== 'state' || msg.state?.room !== buzzerState.room) return;
    // A slower copy on WebRTC proves the channel is alive but must never rewind state.
    if (direct && msg.rev > (session.directRev || 0)) {
      session.directRev=msg.rev;
      session.directAt=Date.now();
    }
    if (msg.rev <= revision) return;
    if (msg.echo?.device===device && Number.isFinite(msg.echo.sent)) {
      const now = performance.now();
      session.rtt = Math.max(0,Math.round(now-msg.echo.sent));
      const samples = session.samples;
      samples.push({rtt:session.rtt,offset:now-session.rtt/2-msg.hostNow,direct});
      if (samples.length>6) samples.shift();
      const fast = samples.filter(p=>p.direct===direct).sort((a,b)=>a.rtt-b.rtt).slice(0,3);
      fast.sort((a,b)=>a.offset-b.offset);
      session.offset = fast.length===2 ? (fast[0].offset+fast[1].offset)/2 : fast[Math.floor(fast.length/2)].offset;
    }
    revision = msg.rev;
    lastReply = Date.now();
    if (msg.state.round !== buzzerState.round) {
      clearTimeout(session.timer);
      session.unlockAt = Math.min(performance.now()+450,
        (msg.opensAt || 0)+(session.offset ?? performance.now()-msg.hostNow));
      const delay = session.unlockAt-performance.now();
      if(delay>0) session.timer=setTimeout(()=>{if(session) status();},Math.ceil(delay)+2);
    }
    buzzerState = msg.state;
    rosterCache = msg.teams;
    phoneReady = !!rosterCache[idx];
    showWildPhone(msg.wild);
    showEggPhone(msg.eggs, session.offset ?? performance.now()-msg.hostNow);
    showAnimePhone(msg.anime, session.offset ?? performance.now()-msg.hostNow);
    if (!buzzerState.isOpen || buzzerState.round !== pendingPress?.round ||
        buzzerState.presses.some(p=>p.teamIdx===idx) || buzzerState.wrongTeams.includes(idx)) {
      clearPendingPress();
    } else if (msg.echo?.device===device) retryPress();
    status();
    return;
  }
  if (!state.teams[idx] || !/^[a-f0-9]{32}$/.test(msg.device)) return;
  const id = idx+'-'+msg.device;
  const prev = links.get(id);
  const now = Date.now();
  if (msg.type === 'hello') {
    if (prev && (msg.seq ? msg.seq<=prev.seq : now-prev.seen<1000)) return;
    const recent = (prev?.recent || []).slice(-4);
    if (Number.isFinite(msg.rtt)) recent.push(msg.rtt);
    links.set(id,{idx,wildBid:msg.wildBid===true,movies:msg.movies===true,animeDuel:msg.animeDuel===true,seen:now,seq:msg.seq||0,direct,cloud,http,recent,rtt:Number.isFinite(msg.rtt)?msg.rtt:null});
    snapshot(idx,{device:msg.device,sent:msg.sent});
    updateSyncStatusLabel();
  } else if (prev && msg.type === 'wildBid') {
    receiveWildBid(idx,msg);
  } else if (prev && msg.type === 'eggVeto') {
    eggDuel?.receive(idx,msg);
  } else if (prev && msg.type === 'animeAnswer') {
    animeDuel?.receive(idx,msg);
  } else if (prev && msg.type === 'reaction' && typeof msg.emoji === 'string') {
    handleIncomingReaction({teamIdx:idx,emoji:msg.emoji.slice(0,8),reactionId:msg.id});
  } else if (prev && msg.type === 'press' && buzzerState.isOpen &&
             msg.round === buzzerState.round && isQuestionReadyForBuzz()) {
    if (performance.now()+20 < session.opensAt) return;
    if (buzzerState.presses.some(p=>p.teamIdx===idx)) {
      if (now-(prev.lastAck || 0)>150) {
        prev.lastAck=now;
        snapshot(idx);
      }
      return;
    }
    recordTeamPress(idx,String(msg.name||'').slice(0,40));
  }
}

async function decodePacket(s,topic,bytes,direct=false,cloud=false,http=false) {
  if (session !== s || bytes.length < 29 || bytes.length > 65536) return;
  const idx = Number(topic.slice(s.base.length).split('/')[0]);
  if (!s.keys[idx] || topic !== s.base+idx+(mobile?'/down':'/up')) return;
  const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),
    additionalData:encoder.encode(topic)},s.keys[idx],bytes.subarray(12));
  if (session !== s) return;
  const msg=JSON.parse(decoder.decode(data));
  if (http && msg.type==='state' && mobile && msg.rev>(s.httpRev||0)) {
    s.httpRev=msg.rev;
    s.httpAt=Date.now();
  }
  if (cloud && mobile && msg.type==='state' && msg.rev>(s.cloudRev||0)) {
    s.cloudRev=msg.rev;
    s.cloudAt=Date.now();
  }
  // Suppress identical action copies arriving over several transports.
  if (!mobile && !['hello','press'].includes(msg.type)) {
    const id=idx+'-'+bytes.subarray(0,12).join('.');
    const seen=s.actions ??= new Set();
    if (seen.has(id)) return;
    seen.add(id);
    if (seen.size>512) seen.delete(seen.values().next().value);
  }
  receive(idx,msg,direct,cloud,http);
}

// One encrypted multiplexed socket per browser. Never queue stale actions offline.
// Some mobile networks accept HTTPS but never complete a WebSocket handshake.
// Keep one long poll only while the normal room transport is unavailable.
function setupHttp(s, reg) {
  const url='https://svoya-igra-ws.knyazev1234.workers.dev/v1/'+buzzerState.room;
  const auth={...reg,id:randomKey()};
  const active=new Set();
  async function post(data,timeout) {
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),timeout);
    active.add(ctrl);
    try {
      const res=await fetch(url,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
        body:JSON.stringify(data),signal:ctrl.signal});
      if (!res.ok) throw Error('HTTP '+res.status);
      return await res.text();
    } finally { clearTimeout(timer);active.delete(ctrl); }
  }
  let polling=false, failures=0, next=0;
  const needed=()=>!s.cloudReady || (mobile && Date.now()-(s.cloudAt||0)>3500);
  s.sendHttp=(idx,packet)=>{
    if (!s.http || !needed() || active.size>=24) return;
    let str=String.fromCharCode(idx);
    for(let i=0;i<packet.length;i+=8192) str+=String.fromCharCode(...packet.subarray(i,i+8192));
    post({...auth,packet:btoa(str)},3500).catch(()=>{});
  };
  async function poll(){
    if (session!==s || polling || Date.now()<next) return;
    if (!needed()) { s.http=false;return; }
    polling=true;
    s.http=true;
    try {
      const batch=JSON.parse(await post(auth,15000));
      if (session!==s) return;
      failures=0;
      for (const encoded of batch) {
        const frame=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
        const topic=s.base+frame[0]+(mobile?'/down':'/up');
        s.queue=s.queue.then(()=>decodePacket(s,topic,frame.subarray(1),false,false,true)).catch(()=>{});
      }
    } catch {
      s.http=false;
      next=Date.now()+Math.min(12000,500*2**Math.min(5,failures++));
    } finally {
      polling=false;
      if (session===s) s.httpTimer=setTimeout(poll,Math.max(20,next-Date.now()));
    }
  }
  s.probeHttp=()=>{
    if ((!httpsOnly && Date.now()-s.start<1800) || session!==s || !needed() || polling || Date.now()<next) return;
    clearTimeout(s.httpTimer);
    poll();
    if (mobile) hello();
    else syncTeamsRosterToPeers();
  };
  s.stopHttp=()=>{
    clearTimeout(s.httpTimer);
    for (const c of active) c.abort();
  };
}

function startCloud(s, keys) {
  async function register() {
    const routes = {};
    for (const [i,key] of Object.entries(keys)) {
      const digest = await crypto.subtle.digest('SHA-256',encoder.encode('ws-v1/'+s.base+i+'/'+key));
      routes[i] = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    }
    const registration = JSON.stringify({role:mobile?'team':'host',routes});
    if (session!==s) return;
    if (typeof fetch==='function') setupHttp(s,JSON.parse(registration));
    if (httpsOnly) { s.probeHttp?.(); return; }
    let failures = 0;
    function open() {
      if (session!==s) return;
      clearTimeout(s.cloudRetry);
      const old = s.cloud;
      s.cloud = null;
      s.cloudReady = false;
      s.cloudAt = 0;
      clearInterval(s.cloudWatch);
      old?.close();
      function retry() {
        if (session!==s) return;
        s.cloudRetry=setTimeout(open,Math.min(12000,500*2**Math.min(5,failures++))+Math.random()*400);
      }
      let ws;
      try { ws = new WebSocket('wss://svoya-igra-ws.knyazev1234.workers.dev/v1/'+buzzerState.room); }
      catch { retry(); return; }
      s.cloud=ws;
      ws.binaryType='arraybuffer';
      const current=()=>session===s && s.cloud===ws;
      let heard=Date.now();
      ws.onopen=()=>{ if (current()) ws.send(registration); };
      ws.onmessage=({data})=>{
        if (!current()) return;
        heard=Date.now();
        if (data==='pong') return;
        if (data==='ready') {
          failures=0;
          s.cloudReady=true;
          if (mobile) { hello(); retryPress(); }
          else syncTeamsRosterToPeers();
          status();
          return;
        }
        if (!s.cloudReady || !(data instanceof ArrayBuffer)) return;
        const frame=new Uint8Array(data);
        const topic=s.base+frame[0]+(mobile?'/down':'/up');
        s.queue=s.queue.then(()=>decodePacket(s,topic,frame.subarray(1),false,true)).catch(()=>{});
      };
      ws.onclose=()=>{
        if (!current()) return;
        clearInterval(s.cloudWatch);
        s.cloud=null;
        s.cloudReady=false;
        s.cloudAt=0;
        s.probeHttp?.();
        retry();
        status();
      };
      ws.onerror=()=>ws.close();
      s.cloudWatch=setInterval(()=>{
        if (!current()) return;
        if (Date.now()-heard>9000) return open();
        if (s.cloudReady && ws.readyState===1) ws.send('ping');
      },3000);
      s.checkCloud=()=>{ if (!s.cloud || Date.now()-heard>6000) open(); };
    }
    open();
  }
  register().catch(()=>console.warn('Cloudflare недоступен, работают резервные каналы'));
}

function connectBroker(s,url) {
  const c = mqtt.connect(url,{connectTimeout:8000,reconnectPeriod:1800,keepalive:15,
    resubscribe:false,queueQoSZero:false,clientId:'si'+randomKey().slice(0,20)});
  s.clients.push(c);
  s.brokers.set(url,c);
  c.on('connect',()=>{
    c.subscribe(s.base+(mobile?getCurrentMobileTeamIdx()+'/down':'+/up'),(err,grants)=>{
      if (s!==session || s.brokers.get(url)!==c || err || !c.connected || grants?.[0]?.qos===128) return;
      s.ready.add(c);
      if (mobile) hello();
      else syncTeamsRosterToPeers();
      status();
    });
  });
  c.on('message',(topic,data,packet)=>{
    if (packet.retain || s.brokers.get(url)!==c) return;
    // Расшифровываем в порядке доставки, даже при одновременных нажатиях.
    s.queue = s.queue.then(()=>decodePacket(s,topic,data)).catch(()=>{});
  });
  c.on('error',e=>console.warn('QR',e.message));
  c.on('close',()=>{s.ready.delete(c);if (session===s) status();});
}

async function initRoomStream() {
  if (session) return;
  if (!mobile && !teamKeys) { newRoom(); return; }
  if (mobile && (Number(getQueryParam('team')) >= MAX_TEAMS || !/^[a-f0-9]{32}$/.test(location.hash.slice(1)) || !/^[A-Z2-9]{6}$/.test(getQueryParam('room')))) {
    lastLinkStatus = 'Ссылка неполная. Откройте свежий QR в Chrome или Safari.';
    return updateSyncStatusLabel();
  }
  const s = session = {samples:[],channels:new Map(),directAt:0,brokers:new Map(),clients:[],ready:new Set(),keys:[],queue:Promise.resolve(),
    base:'si-v2/'+buzzerState.room+'/',start:Date.now()};
  status();
  try {
    const mqttReady = !httpsOnly && loadMqtt().then(()=>true,()=>false);
    const keys = mobile ? {[getCurrentMobileTeamIdx()]:location.hash.slice(1)} : teamKeys;
    for (const [i,key] of Object.entries(keys)) {
      const raw = Uint8Array.from(key.match(/../g),pair=>parseInt(pair,16));
      s.keys[i] = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
    }
    if (s!==session) return;
    s.initialized=true;
    startCloud(s,keys);
    startDirect(s);
    if (await mqttReady && s===session) brokers.forEach(url=>connectBroker(s,url));
  } catch {
    if (session!==s) return;
    stopNetwork();
    loadingMqtt = null;
    lastLinkStatus='Ошибка загрузки QR v6. Откройте HTTPS-сайт и обновите страницу.';
    updateSyncStatusLabel();
  }
}

// Rotate one broker at a time. Keep the existing room, keys, sequence and press.
function refreshBroker(s,url) {
  const c=s.brokers.get(url);
  if (!c || session!==s || (c.connected && s.ready.has(c) && (!mobile || Date.now()-lastReply<4500))) return;
  s.brokers.delete(url);
  s.ready.delete(c);
  s.clients=s.clients.filter(client=>client!==c);
  c.end(true);
  connectBroker(s,url);
}
function recoverRoutes(s) {
  const now=Date.now();
  if (s!==session || !s.initialized || now<(s.recoverAt||0)) return;
  s.recoverAt=now+10000;
  s.checkCloud?.();
  if (mobile) {
    s.samples.length=0;
    s.rtt=s.offset=null;
    if (!s.peer || s.channels.size || now-(s.peerStarted||0)>4000) {
      s.nextTry=0;
      startDirect(s);
    }
  }
  refreshBroker(s,brokers[0]);
  setTimeout(()=>{
    if (session===s) refreshBroker(s,brokers[1]);
  },1400);
}
function probeRoutes(changed=false) {
  const s=session;
  if (!s?.initialized) return;
  if (mobile) {
    if (Date.now()-lastReply>9500) phoneReady=false;
    hello();
    retryPress();
  } else syncTeamsRosterToPeers();
  status();
  if (changed) {
    s.checkCloud?.();
    s.probeHttp?.();
    const since=Date.now();
    clearTimeout(s.probeTimer);
    s.probeTimer=setTimeout(()=>{
      if (session!==s) return;
      if (mobile && (lastReply>since || (!lastReply && Date.now()-s.start<4500))) return;
      if (!mobile && links.size && [...links.values()].every(p=>p.seen>since)) return;
      recoverRoutes(s);
    },650);
  }
}
setInterval(()=>{
  const s=session;
  if (!s?.initialized) return;
  const now = Date.now();
  startDirect(s);
  s.probeHttp?.();
  if (mobile) {
    if (now-lastReply>9500) phoneReady=false;
    if (now-(lastReply || s.start)>4800) recoverRoutes(s);
    hello();
    if (pending && now-pendingPress.started>=4500) clearPendingPress();
  } else {
    if (links.size && [...links.values()].every(info=>now-info.seen>6000)) recoverRoutes(s);
    for (const [id,info] of links) if (now-info.seen>12000) links.delete(id);
  }
  status();
},2000);
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) probeRoutes(mobile);
});
window.addEventListener('pageshow',()=>probeRoutes(mobile));
window.addEventListener('online',()=>probeRoutes(true));
window.addEventListener('offline',()=>{
  if (mobile && session) {phoneReady=false;status();}
});
navigator.connection?.addEventListener?.('change',()=>probeRoutes(true));

// WebRTC работает параллельно с MQTT. Ключ команды не передаётся серверу сигнализации.
function startDirect(s) {
  if (httpsOnly) return;
  if (!window.Peer || !window.RTCPeerConnection) return;
  if (s.channels.size && mobile) {
    if (Date.now()-Math.max(s.directAt,s.channelOpenedAt||0)<9500) return;
  } else if (s.nextTry>Date.now()) return;
  if (!mobile && s.peer?.open) return;
  if (!mobile && s.channels.size && !s.peer?.destroyed) {
    if (s.peer?.disconnected) {
      s.nextTry=Date.now()+5000;
      try { s.peer.reconnect(); } catch (e) { console.warn('QR',e.message); }
    }
    return;
  }
  s.nextTry = Date.now()+15000;
  s.peerStarted=Date.now();
  const old = s.peer;
  s.peer = null;
  s.channels.clear();
  s.directAt=0;
  old?.destroy();
  const id = 'quiz3-'+buzzerState.room;
  let peer;
  try { peer = s.peer = new Peer(mobile ? 'p'+randomKey() : id,{secure:true,debug:0}); }
  catch { return; }
  const current = ()=>session===s && peer===s.peer;
  function bind(channel,idx) {
    if (!current() || !Number.isInteger(idx) || !s.keys[idx]) {channel.close();return;}
    const remove = ()=>{
      s.channels.delete(channel);
      if (current() && mobile) {
        s.directAt=0;
        s.nextTry=Date.now()+2500;
        hello();
      }
    };
    channel.on('open',()=>{
      if (!current()) return channel.close();
      s.channels.set(channel,idx);
      s.channelOpenedAt=Date.now();
      if (mobile) hello();
      status();
    });
    channel.on('data',data=>{
      if (!current() || !s.channels.has(channel)) return;
      const topic = s.base+idx+(mobile?'/down':'/up');
      const bytes = new Uint8Array(data);
      s.queue = s.queue.then(()=>decodePacket(s,topic,bytes,true)).catch(()=>{});
    });
    channel.on('close',remove);
    channel.on('error',remove);
  }
  peer.on('open',()=>{
    if (!current()) return;
    status();
    if (mobile) {
      const idx=getCurrentMobileTeamIdx();
      bind(peer.connect(id,{metadata:{idx},serialization:'raw',reliable:true}),idx);
    }
  });
  peer.on('connection',channel=>{
    if (mobile) channel.close();
    else bind(channel,channel.metadata?.idx);
  });
  peer.on('error',err=>{
    if (current() && err.type==='peer-unavailable') s.nextTry=Date.now()+3500;
  });
  peer.on('disconnected',()=>{
    if (current() && !mobile && !peer.destroyed) {
      setTimeout(()=>{if (current() && peer.disconnected && !peer.destroyed) peer.reconnect();},2500);
    }
  });
}

