// Пульт фиксирует время в шкале ведущего до отправки и повторяет тот же пакет.
const useRequests = new URLSearchParams(location.search).get('legacy')!=='1';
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
    const stats = [...links.values()].filter(info=>info.idx===i).map(info=>
      (info.route || 'HTTPS') + (info.rtt == null ? '' : ' · ' + info.rtt + ' мс'));
    el.textContent = count ? '🟢 '+count+' на связи · '+stats.join(', ') : 'Ждём подключения';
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
  const httpsUp=useRequests && Date.now()-(session.httpAt||0)<16000;
  const online = httpsUp || session.ready.size > 0 || session.channels.size > 0 || (!mobile && session.peer?.open);
  const route = session.lastRoute || 'HTTPS';
  const timing = session.rtt == null ? '' : ' · ' + session.rtt + ' мс туда и обратно';
  if (mobile && !online && !canBufferPress()) phoneReady = false;
  lastLinkStatus = !online ? (Date.now()-session.start < 8500 ? 'Соединяемся…' :
    'Сеть не отвечает. Попробуйте другую сеть или отключите VPN.') :
    !mobile ? '🟢 Комната готова · '+(httpsUp?'HTTPS + резерв':'WebRTC / MQTT') : phoneReady ? '🟢 На связи · QR · по времени · ' + route + timing :
    'Сеть доступна. Ждём ведущего. Проверьте код комнаты.';
  if (useRequests && !online) lastLinkStatus=Date.now()-session.start<5500?'Проверяем HTTPS…':'Нет ответа Cloudflare · повторяем запрос';
  if (useRequests && mobile && session.backup && Date.now()-(lastReply || session.start)>3800) {
    lastLinkStatus=(httpsUp?'Нет ответа ведущего':session.httpProblem || 'Нет ответа Cloudflare')+' · ищем резервный канал';
  }
  if (mobile && !online && canBufferPress()) lastLinkStatus='Связь прервалась · нажатие можно сохранить';
  if (mobile && pending && !online) lastLinkStatus='Нажатие сохранено · ищем связь…';
  updateSyncStatusLabel();
  if (mobile && !phoneReady && !pending) document.getElementById('mbPressBtn').textContent =
    online ? 'ЖДЁМ ВЕДУЩЕГО' : 'ПОДКЛЮЧЕНИЕ…';
  if (mobile && phoneReady && waitingForStart()) {
    document.getElementById('mbPressBtn').textContent = 'ПРИГОТОВЬТЕСЬ';
    document.getElementById('mbStatusBox').textContent = lastLinkStatus;
  }
}

function stopNetwork() {
  if (mobile) { showAnimePhone(null); showEggPhone(null); }
  const old = session;
  session = null;
  phoneReady = pending = false;
  clearTimedPress();
  lastReply=0;
  links.clear();
  clearTimeout(old?.timer);
  old?.cancelRequests?.();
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
  if (body.type==='press' && (pendingPress!==body || Date.now()-body.started>=PRESS_TTL)) return;
  if (s.sendFrame) {
    s.sendFrame(idx,packet);
    if (!mobile && !s.backupTeams?.has(idx)) return;
  }
  for (const [channel,team] of s.channels) {
    if (team===idx && channel.open) {
      try { channel.send(packet.buffer); } catch { channel.close(); }
    }
  }
  for (const c of s.ready) if (c.connected) { try { c.publish(topic,packet); } catch {} }
}

// Монотонные часы ведущего. Телефоны оценивают смещение по короткому обмену с ним.
function waitingForStart() {
  return buzzerState.isOpen && session?.unlockAt > performance.now();
}
function snapshot(idx,echo) {
  publish(idx,{type:'state',echo,rev:++revision,hostNow:performance.now(),opensAt:session?.opensAt,eggs:eggDuel?.view(idx),anime:animeDuel?.view(idx),state:buzzerState,teams:getCompactRoster()});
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

const PRESS_TTL = 4500;
let retryTimer, lastTransmit=0;
function canBufferPress() {
  return !!session && Number.isFinite(session.offset) && buzzerState.isOpen &&
    Date.now()-lastReply < 9500 && !!rosterCache[getCurrentMobileTeamIdx()];
}
function canPress() {
  const i = getCurrentMobileTeamIdx();
  return canBufferPress() && !waitingForStart() && !pending && !buzzerState.wrongTeams.includes(i)
    && !buzzerState.presses.some(p=>p.teamIdx===i);
}
function clearTimedPress() {
  clearTimeout(retryTimer);
  pending=false;
  pendingPress=null;
}
function retryTimedPress() {
  const p=pendingPress;
  if (!p || !session) return;
  clearTimeout(retryTimer);
  const age=Date.now()-p.started;
  if (age<0 || age>=PRESS_TTL || !buzzerState.isOpen || p.round!==buzzerState.round) {
    clearTimedPress();
    session.unconfirmed=p.round;
    status();
    return;
  }
  if (Date.now()-lastTransmit>=70 && (session.sendFrame || session.ready.size || session.channels.size)) {
    lastTransmit=Date.now();
    publish(getCurrentMobileTeamIdx(),p);
  }
  retryTimer=setTimeout(retryTimedPress,Math.min(PRESS_TTL-age,age<2000?180:450));
}
function sendPress(name,tap=performance.now()) {
  if (!canPress()) return;
  pending=true;
  lastTransmit=0;
  session.unconfirmed=null;
  pendingPress={type:'press',device,round:buzzerState.round,name,started:Date.now(),
    pressId:randomKey(), tappedAt:tap-session.offset};
  retryTimedPress();
  updateMobileBuzzerUI();
}
function sendReaction(emoji, id = randomKey()) {
  if (phoneReady) publish(getCurrentMobileTeamIdx(),{type:'reaction',device,emoji,id});
}
function hello() {
  publish(getCurrentMobileTeamIdx(),{type:'hello',animeDuel:true,device,seq:++session.seq,
    sent:performance.now(),rtt:session.rtt});
  retryTimedPress();
}

function receive(idx,msg,direct,route) {
  if (mobile) {
    if (msg.type !== 'state' || msg.state?.room !== buzzerState.room || msg.rev <= revision) return;
    if (direct) session.directAt = Date.now();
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
    session.lastRoute=route;
    revision = msg.rev;
    lastReply = Date.now();
    if (msg.state.round !== buzzerState.round || (!session.unlockSynced && Number.isFinite(session.offset))) {
      session.unlockSynced=Number.isFinite(session.offset);
      clearTimeout(session.timer);
      session.unlockAt = Math.min(performance.now()+450,
        (msg.opensAt || 0)+(session.offset ?? performance.now()-msg.hostNow));
      const delay = session.unlockAt-performance.now();
      if(delay>0) session.timer=setTimeout(()=>{if(session) status();},Math.ceil(delay)+2);
    }
    buzzerState = msg.state;
    rosterCache = msg.teams;
    phoneReady = !!rosterCache[idx] && Number.isFinite(session.offset);
    showEggPhone(msg.eggs, session.offset ?? performance.now()-msg.hostNow);
    showAnimePhone(msg.anime, session.offset ?? performance.now()-msg.hostNow);
    if (!buzzerState.isOpen || buzzerState.round !== pendingPress?.round ||
        buzzerState.presses.some(p=>p.teamIdx===idx) || buzzerState.wrongTeams.includes(idx)) {
      clearTimedPress();
    }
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
    links.set(id,{idx,route,animeDuel:msg.animeDuel===true,seen:now,seq:msg.seq||0,direct,recent,rtt:Number.isFinite(msg.rtt)?msg.rtt:null});
    snapshot(idx,{device:msg.device,sent:msg.sent});
    updateSyncStatusLabel();
  } else if (prev && msg.type === 'eggVeto') {
    eggDuel?.receive(idx,msg);
  } else if (prev && msg.type === 'animeAnswer') {
    animeDuel?.receive(idx,msg);
  } else if (prev && msg.type === 'reaction' && typeof msg.emoji === 'string') {
    handleIncomingReaction({teamIdx:idx,emoji:msg.emoji.slice(0,8),reactionId:msg.id});
  } else if (prev && msg.type === 'press' && buzzerState.isOpen &&
             msg.round === buzzerState.round && isQuestionReadyForBuzz()) {
    const received = performance.now();
    const start = session.opensAt || 0;
    if (received+20 < start || !Number.isFinite(msg.tappedAt) ||
        !/^[a-f0-9]{32}$/.test(msg.pressId) || msg.tappedAt < start-150 ||
        msg.tappedAt > received+150 || received-msg.tappedAt>PRESS_TTL) return;
    if (buzzerState.presses.some(p=>p.teamIdx===idx)) {
      if (now-(prev.lastAck||0)>150) { prev.lastAck=now; snapshot(idx); }
      return;
    }
    const tap=Math.min(received,Math.max(start,msg.tappedAt));
    if (applyPressEntry({teamIdx:idx,playerName:String(msg.name||'').slice(0,40),
        pressId:idx+'-'+msg.pressId,tap})) saveBuzzerState();
  }
}

async function decodePacket(s,topic,bytes,direct=false,http=false) {
  if (session !== s || bytes.length < 29 || bytes.length > 65536) return;
  const idx = Number(topic.slice(s.base.length).split('/')[0]);
  if (!s.keys[idx] || topic !== s.base+idx+(mobile?'/down':'/up')) return;
  const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),
    additionalData:encoder.encode(topic)},s.keys[idx],bytes.subarray(12));
  if (session !== s) return;
  if (!mobile && !http) s.backupTeams?.add(idx);
  receive(idx,JSON.parse(decoder.decode(data)),direct,http?'HTTPS':direct?'WebRTC':'MQTT');
}

function connectBroker(s,url) {
  const c = mqtt.connect(url,{connectTimeout:8000,reconnectPeriod:850,keepalive:15,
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

// One HTTPS inbox per group of ten (Worker v2 uses single-digit route numbers).
// A send never waits for the outstanding read. Only encrypted frames leave the page.
async function startRequests(s,keys) {
  const url='https://svoya-igra-ws.knyazev1234.workers.dev/v1/'+buzzerState.room;
  const groups=new Map(), active=new Set();
  for (const [i,key] of Object.entries(keys)) {
    const base=10*Math.floor(Number(i)/10);
    if (!groups.has(base)) groups.set(base,{role:mobile?'team':'host',id:randomKey(),routes:{}});
    const digest=await crypto.subtle.digest('SHA-256',encoder.encode('http-tap/'+s.base+i+'/'+key));
    groups.get(base).routes[i-base]=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }
  if (session!==s) return;
  const reads=new Set();
  s.restartReads=()=>{ for(const ctrl of reads)ctrl.abort(); };
  async function post(data,ms) {
    const controller=new AbortController();
    active.add(controller);
    if (!data.packet) reads.add(controller);
    const timeout=setTimeout(()=>controller.abort(),ms);
    try {
      const res=await fetch(url,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
        body:JSON.stringify(data),signal:controller.signal});
      if (!res.ok) throw Error('HTTP '+res.status);
      const body=await res.text();
      s.httpAt=Date.now();
      return body;
    } catch (err) {
      if (data.packet) {
        s.httpProblem=err.name==='AbortError'?'Тайм-аут HTTPS':/^HTTP [0-9]+$/.test(err.message)?err.message:'Ошибка сети HTTPS';
        if (mobile && session===s && (pending || Date.now()-(lastReply||s.start)>2000)) startBackup(s);
      }
      throw err;
    } finally {clearTimeout(timeout);active.delete(controller);reads.delete(controller);}
  }
  s.cancelRequests=()=>{for(const c of active)c.abort();};
  s.sendFrame=(idx,packet)=>{
    const base=idx-idx%10;
    let str=String.fromCharCode(idx-base);
    for(let i=0;i<packet.length;i+=8192) str+=String.fromCharCode(...packet.subarray(i,i+8192));
    post({...groups.get(base),packet:btoa(str)},3200).catch(()=>{});
  };
  async function read(base,auth,failures=0) {
    if (session!==s) return;
    try {
      // The worker flushes a previous read when the same inbox is polled again.
      // Keep the timeout below both the press lifetime and the phone readiness limit.
      const timeout=mobile || [...links.values()].some(l=>l.idx>=base && l.idx<base+10) ? 3000 : 5500;
      const response=post(auth,timeout);
      if (failures && mobile) hello();
      const frames=JSON.parse(await response);
      if (session!==s) return;
      failures=0;
      for(const encoded of frames) {
        const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
        if (!Object.prototype.hasOwnProperty.call(auth.routes,bytes[0])) continue;
        const topic=s.base+(base+bytes[0])+(mobile?'/down':'/up');
        s.queue=s.queue.then(()=>decodePacket(s,topic,bytes.subarray(1),false,true)).catch(()=>{});
      }
    } catch {
      failures++;
    }
    if(session!==s) return;
    status();
    setTimeout(()=>read(base,auth,failures),failures?Math.min(1200,100*2**Math.min(4,failures-1)):20);
  }
  for(const [base,auth] of groups) read(base,auth);
  if(!mobile) snapshot(0);
  if(mobile) {
    hello();
    for(const delay of [350,950])setTimeout(()=>{if(session===s)hello();},delay);
  }
}

function startBackup(s) {
  if (s!==session || s.backup) return;
  s.backup=true;
  s.backupTeams=new Set();
  startDirect(s);
  loadMqtt().then(()=>{
    if (session===s) brokers.forEach(url=>connectBroker(s,url));
  }).catch(()=>{loadingMqtt=null;});
}

async function initRoomStream() {
  if (session) return;
  if (!mobile && !teamKeys) { newRoom(); return; }
  if (mobile && (!/^[a-f0-9]{32}$/.test(location.hash.slice(1)) || !/^[A-Z2-9]{6}$/.test(getQueryParam('room')))) {
    lastLinkStatus = 'Ссылка неполная. Откройте свежий QR в Chrome или Safari.';
    return updateSyncStatusLabel();
  }
  const s = session = {samples:[],channels:new Map(),seq:0,directAt:0,clients:[],ready:new Set(),keys:[],queue:Promise.resolve(),
    base:'si-v2/'+buzzerState.room+'/',start:Date.now()};
  status();
  try {
    const mqttReady = !useRequests && loadMqtt().then(()=>true,()=>false);
    const keys = mobile ? {[getCurrentMobileTeamIdx()]:location.hash.slice(1)} : teamKeys;
    for (const [i,key] of Object.entries(keys)) {
      const raw = Uint8Array.from(key.match(/../g),pair=>parseInt(pair,16));
      s.keys[i] = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
    }
    if (s!==session) return;
    if (useRequests) {
      if (!mobile) startBackup(s);
      await startRequests(s,keys);
      return;
    }
    startDirect(s);
    if (await mqttReady && s===session) brokers.forEach(url=>connectBroker(s,url));
  } catch {
    if (session!==s) return;
    stopNetwork();
    loadingMqtt = null;
    lastLinkStatus='Ошибка загрузки пульта. Откройте HTTPS-сайт и обновите страницу.';
    updateSyncStatusLabel();
  }
}

setInterval(()=>{
  if (!session) return;
  const now = Date.now();
  if (mobile && useRequests && session.sendFrame && now-(lastReply||session.start)>=3800) startBackup(session);
  startDirect(session);
  if (mobile) {
    if (now-lastReply>9500) phoneReady=false;
    hello();

  } else {
    for (const [id,info] of links) if (now-info.seen>12000) links.delete(id);
  }
  status();
},2000);
window.addEventListener('online',()=>{
  if (!session) return;
  session.restartReads?.();
  if (mobile) { session.nextTry=0; startDirect(session); hello(); }
  else syncTeamsRosterToPeers();
});
function resumeRequests() {
  if (!session?.restartReads || document.hidden) return;
  session.restartReads();
  if (mobile) {
    if (Date.now()-lastReply>9500) {
      phoneReady=false;
      session.samples=[];
      session.offset=undefined;
      session.unlockSynced=false;
    }
    status();
  } else syncTeamsRosterToPeers();
}
window.addEventListener('pageshow',event=>{if(event.persisted) resumeRequests();});
document.addEventListener('visibilitychange',()=>{
  if (session?.restartReads) return resumeRequests();
  if (!document.hidden && session && !mobile) syncTeamsRosterToPeers();
  if (mobile && !document.hidden && session) {
    if (Date.now()-lastReply>9500) phoneReady=false;
    hello();
    status();
  }
});

// WebRTC работает параллельно с MQTT. Ключ команды не передаётся серверу сигнализации.
function startDirect(s) {
  if (useRequests && !s.backup) return;
  if (!window.Peer || !window.RTCPeerConnection || s.nextTry>Date.now()) return;
  if (s.channels.size && mobile && Date.now()-lastReply<9500) return;
  if (s.peer?.open && !mobile) return;
  s.nextTry = Date.now()+15000;
  const old = s.peer;
  s.peer = null;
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

